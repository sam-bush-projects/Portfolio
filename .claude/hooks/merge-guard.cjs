// PreToolUse hook (Bash): deny the steps that belong to a human — merging,
// auto-merge, adding to the merge queue, approving, pushing to the default
// branch, force-pushing, the migration-reviewed label, and skipping the
// pre-commit hook. An agent queues a PR only with `npm run pr:queue`.
// Fails closed: any internal error blocks the call (exit 2).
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
  "For a PR the human asked you to queue, run npm run pr:queue <n>.";

const MESSAGES = {
  merge: `merging is for a human. Hand the PR over; a human merges after every check has finished. ${QUEUE_HINT}`,
  auto: `auto-merge is for a human. Leave the merge to a human. ${QUEUE_HINT}`,
  queue: `adding to the merge queue is for a human. ${QUEUE_HINT}`,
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

const GH_GLOBAL_WITH_VALUE = new Set(["-R", "--repo", "--hostname"]);
// The same flags with the value in one word: -Ro/r, --repo=o/r.
const GH_GLOBAL_ONE_WORD = /^(-R.|--(repo|hostname)=)/;

function checkGh(args, command) {
  const words = [];
  for (let i = 0; i < args.length; i += 1) {
    if (GH_GLOBAL_WITH_VALUE.has(args[i])) i += 1;
    else if (!GH_GLOBAL_ONE_WORD.test(args[i])) words.push(args[i]);
  }
  const [group, sub, ...rest] = words;
  if (group === "pr" && sub === "merge") {
    if (rest.includes("--disable-auto")) return;
    throw new Denied(rest.includes("--auto") ? "auto" : "merge", command);
  }
  if (group === "pr" && sub === "review") {
    if (
      rest.some((a) => a === "--approve" || /^-[A-Za-z]*a[A-Za-z]*$/.test(a))
    ) {
      throw new Denied("approve", command);
    }
  }
  if ((group === "pr" || group === "issue") && sub === "edit") {
    for (let i = 0; i < rest.length; i += 1) {
      let labels = null;
      if (rest[i] === "--add-label") labels = rest[i + 1] ?? "";
      else if (rest[i].startsWith("--add-label=")) labels = rest[i].slice(12);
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
  if (group === "api") checkGhApi(words.slice(1), command);
}

const API_OPTS_WITH_VALUE = new Set([
  "-X",
  "--method",
  "-H",
  "--header",
  "-q",
  "--jq",
  "-t",
  "--template",
  "--input",
  "-p",
  "--preview",
  "--cache",
]);
const API_FIELD_OPTS = new Set(["-f", "--raw-field", "-F", "--field"]);

function checkGhApi(args, command) {
  let method = null;
  let endpoint = null;
  const fields = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "-X" || arg === "--method") {
      method = (args[i + 1] ?? "").toUpperCase();
      i += 1;
    } else if (arg.startsWith("--method=")) {
      method = arg.slice(9).toUpperCase();
    } else if (API_FIELD_OPTS.has(arg)) {
      fields.push(args[i + 1] ?? "");
      i += 1;
    } else if (API_OPTS_WITH_VALUE.has(arg)) {
      i += 1;
    } else if (!arg.startsWith("-") && endpoint === null) {
      endpoint = arg;
    }
  }
  if (!endpoint) return;
  method ??= fields.length > 0 ? "POST" : "GET";
  const body = fields.join("\n");

  if (endpoint === "graphql") {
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
    return;
  }
  if (method === "GET") return;
  const ep = endpoint.replace(/^\/+/, "").replace(/[?#].*$/, "");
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
