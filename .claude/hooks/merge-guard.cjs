// PreToolUse hook (Bash): deny the steps that belong to a human — merging,
// auto-merge, adding to the merge queue, approving, pushing to the default
// branch, force-pushing, the migration-reviewed label, and skipping the
// pre-commit hook. An agent queues a PR only with `npm run pr:queue`.
// Fails closed: any internal error blocks the call (exit 2).
// Known gap: a REST body read from a file (`gh api …/reviews --input x.json`).
// Hooks prevent accidents; they are not a security boundary.
// Spec: docs/specs/hooks.md
"use strict";

const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { simpleCommands, unwrap } = require("./lib/shell.cjs");
const { readInput, projectDir, deny, failClosed } = require("./lib/io.cjs");

const NAME = "merge-guard";
const DEFAULT_BRANCHES = new Set(["master", "main"]);
const LABEL = "migration-reviewed";

const QUEUE_HINT =
  "An agent queues only with npm run pr:queue <n>: its own PR once every check is green, any other only when the human asked for that PR.";

const MESSAGES = {
  merge: `merging is for a human. Hand the PR over; a human merges after every check has finished. ${QUEUE_HINT}`,
  auto: `auto-merge is for a human. Leave the merge to a human. ${QUEUE_HINT}`,
  queue: `adding to the merge queue is for a human. ${QUEUE_HINT}`,
  hidden:
    "a GraphQL query must be in the command, not in a file, a variable or on stdin, so it can be checked. Pass it with -f query='…'.",
  approve:
    "approving is for a human. Comment instead (gh pr review --comment).",
  default:
    "no pushes to the default branch. Push a feature branch and open a PR.",
  force:
    "no force-push. Merge the base into your branch instead of rewriting history.",
  label: "the migration-reviewed label is for a human, after reading the SQL.",
  verify:
    "never skip the pre-commit hook (--no-verify). Fix the step it names.",
};

class Denied extends Error {
  constructor(kind, command) {
    super(kind);
    this.kind = kind;
    this.command = command;
  }
}

const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);

function currentBranch(cwd) {
  const result = spawnSync(
    "git",
    ["symbolic-ref", "--quiet", "--short", "HEAD"],
    {
      cwd,
      encoding: "utf8",
      timeout: 5000,
    },
  );
  return result.status === 0 ? result.stdout.trim() : null;
}

function branchName(ref) {
  return ref.replace(/^refs\/heads\//, "");
}

// --- git -------------------------------------------------------------------

const GIT_OPTS_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
]);

function checkGit(args, cwd, command) {
  let gitCwd = cwd;
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C") gitCwd = path.resolve(gitCwd, args[i + 1] ?? ".");
    if (GIT_OPTS_WITH_VALUE.has(args[i])) i += 2;
    else i += 1;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (sub === "commit") checkCommit(rest, command);
  if (sub === "push") checkPush(rest, gitCwd, command);
}

const COMMIT_OPTS_WITH_VALUE = new Set([
  "-m",
  "-F",
  "-C",
  "-c",
  "-t",
  "--author",
  "--date",
  "--file",
  "--message",
  "--template",
  "--reuse-message",
  "--reedit-message",
  "--fixup",
  "--squash",
  "--cleanup",
  "--trailer",
]);

function checkCommit(args, command) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") break;
    if (arg === "--no-verify") throw new Denied("verify", command);
    if (COMMIT_OPTS_WITH_VALUE.has(arg)) {
      i += 1;
      continue;
    }
    if (/^-[A-Za-z]+$/.test(arg)) {
      // A short-option cluster such as -anm: the letters up to one that takes
      // a value (m, F, C, c, t) are flags.
      for (const letter of arg.slice(1)) {
        if (letter === "n") throw new Denied("verify", command);
        if ("mFCct".includes(letter)) {
          if (arg.endsWith(letter)) i += 1;
          break;
        }
      }
    }
  }
}

const PUSH_OPTS_WITH_VALUE = new Set([
  "-o",
  "--push-option",
  "--repo",
  "--receive-pack",
  "--exec",
]);

function checkPush(args, cwd, command) {
  const positional = [];
  let force = false;
  let del = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--no-verify") throw new Denied("verify", command);
    if (
      arg === "--force" ||
      arg === "--mirror" ||
      arg.startsWith("--force-with-lease") ||
      arg === "--force-if-includes"
    ) {
      force = true;
    } else if (arg === "--delete") {
      del = true;
    } else if (PUSH_OPTS_WITH_VALUE.has(arg)) {
      i += 1;
    } else if (/^-[A-Za-z]+$/.test(arg)) {
      if (arg.includes("f")) force = true;
      if (arg.includes("d")) del = true;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    }
  }
  const refspecs = positional.slice(1);
  if (force || refspecs.some((ref) => ref.startsWith("+"))) {
    throw new Denied("force", command);
  }

  const targets = refspecs.map((ref) => {
    const dst = ref.includes(":") ? ref.split(":").pop() : ref;
    return dst === "HEAD" || dst === "@" ? currentBranch(cwd) : branchName(dst);
  });
  if (refspecs.length === 0 && !del) targets.push(currentBranch(cwd));
  if (targets.some((branch) => branch && DEFAULT_BRANCHES.has(branch))) {
    throw new Denied("default", command);
  }
}

// --- gh --------------------------------------------------------------------

// gh looks for the command name before it knows the command's flags, so it
// skips the word after a bare `-x` or `--word`: `gh pr --squash 12 merge` merges.
const BARE_FLAG = /^(-[^-=]|--[^=]+)$/;

function commandNames(args) {
  const names = [];
  for (let i = 0; i < args.length; i += 1) {
    if (BARE_FLAG.test(args[i])) i += 1;
    else if (!args[i].startsWith("-")) names.push(args[i]);
  }
  return names;
}

// The flags of a command may come before its name, so the rules read all args.
function checkGh(args, command) {
  const [group, sub] = commandNames(args);
  if (group === "pr" && sub === "merge") {
    if (args.includes("--disable-auto")) return;
    throw new Denied(args.includes("--auto") ? "auto" : "merge", command);
  }
  if (group === "pr" && sub === "review") {
    // -a may follow the other switches (-c, -r) and be joined to a value: -abok.
    if (args.some((a) => /^(--approve(=|$)|-[cr]*a)/.test(a))) {
      throw new Denied("approve", command);
    }
  }
  if ((group === "pr" || group === "issue") && sub === "edit") {
    for (let i = 0; i < args.length; i += 1) {
      let labels = null;
      if (args[i] === "--add-label") labels = args[i + 1] ?? "";
      else if (args[i].startsWith("--add-label=")) labels = args[i].slice(12);
      if (
        labels !== null &&
        labels
          .split(",")
          .map((l) => l.trim())
          .includes(LABEL)
      ) {
        throw new Denied("label", command);
      }
    }
  }
  if (group === "api") checkGhApi(args, command);
}

// The `gh api` flags that take a value; any other flag is a switch.
const API_SHORT = {
  X: "method",
  f: "raw-field",
  F: "field",
  H: "header",
  q: "jq",
  t: "template",
  p: "preview",
};
const API_LONG = new Set([
  ...Object.values(API_SHORT),
  "input",
  "cache",
  "hostname",
]);

/** Read `gh api` args as gh does: `-X PUT`, `-XPUT`, `-iX=PUT`, `--method=PUT`. */
function parseApiArgs(args) {
  const words = [];
  const options = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const [, name, value] = /^--([^=]*)(?:=(.*))?$/s.exec(arg);
      if (value !== undefined) options.push([name, value]);
      else if (API_LONG.has(name)) options.push([name, args[(i += 1)] ?? ""]);
    } else if (arg.startsWith("-")) {
      const at = [...arg].findIndex((letter) => letter in API_SHORT);
      if (at === -1) continue;
      const value = arg.slice(at + 1).replace(/^=(?=.)/s, "");
      options.push([API_SHORT[arg[at]], value || (args[(i += 1)] ?? "")]);
    } else {
      words.push(arg);
    }
  }
  return { words, options };
}

function checkGhApi(args, command) {
  const { words, options } = parseApiArgs(args);
  // The endpoint may come before the word `api`: gh -i <endpoint> api.
  const endpoint = words.find((_, i) => i !== words.indexOf("api"));
  if (!endpoint) return;
  const valuesOf = (...names) =>
    options.filter(([name]) => names.includes(name)).map(([, value]) => value);
  const fields = valuesOf("raw-field", "field");
  const fromFile = valuesOf("input").length > 0;
  const method =
    valuesOf("method").pop()?.toUpperCase() ??
    (fields.length > 0 || fromFile ? "POST" : "GET");
  const body = fields.join("\n");
  const ep = endpoint
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(/^\/+/, "")
    .replace(/[?#].*$/, "");

  if (ep === "graphql") {
    if (/enablePullRequestAutoMerge/.test(body))
      throw new Denied("auto", command);
    if (/enqueuePullRequest/.test(body)) throw new Denied("queue", command);
    if (/mergePullRequest/.test(body)) throw new Denied("merge", command);
    if (/addPullRequestReview[\s\S]*APPROVE/.test(body)) {
      throw new Denied("approve", command);
    }
    if (body.includes(LABEL) && /addLabelsToLabelable/.test(body)) {
      throw new Denied("label", command);
    }
    // query=@file, or a query the shell fills in: "$(cat q.graphql)", "$QUERY".
    if (fromFile || fields.some((f) => /^query=\s*[@$]/.test(f))) {
      throw new Denied("hidden", command);
    }
    return;
  }
  if (method === "GET") return;
  if (/(^|\/)auto_merge$/.test(ep)) throw new Denied("auto", command);
  if (/\/pulls\/\d+\/merge$/.test(ep)) throw new Denied("merge", command);
  if (/\/pulls\/\d+\/reviews$/.test(ep) && /event=APPROVE\b/.test(body)) {
    throw new Denied("approve", command);
  }
  if (/\/labels$/.test(ep) && body.includes(LABEL)) {
    throw new Denied("label", command);
  }
}

// --- main ------------------------------------------------------------------

function checkCommand(argv, cwd, depth) {
  const [cmd, ...args] = unwrap(argv);
  if (!cmd) return;
  const text = argv.join(" ");
  if (SHELLS.has(cmd)) {
    const c = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
    if (c !== -1 && args[c + 1] !== undefined && depth < 3) {
      checkLine(args[c + 1], cwd, depth + 1);
    }
    return;
  }
  if (cmd === "git") checkGit(args, cwd, text);
  if (cmd === "gh") checkGh(args, text);
}

function checkLine(line, cwd, depth = 0) {
  for (const words of simpleCommands(line)) {
    checkCommand(
      words.map((w) => w.value),
      cwd,
      depth,
    );
  }
}

function main() {
  const event = readInput();
  if (event.tool_name !== "Bash") return;
  const input = event.tool_input;
  if (!input || typeof input !== "object") {
    throw new TypeError("tool_input is required");
  }
  const cwd = typeof event.cwd === "string" ? event.cwd : projectDir();
  try {
    checkLine(input.command, cwd);
  } catch (error) {
    if (error instanceof Denied) {
      deny(NAME, `${MESSAGES[error.kind]} (${error.command})`);
    }
    throw error;
  }
}

try {
  main();
} catch (error) {
  failClosed(NAME, error);
}
