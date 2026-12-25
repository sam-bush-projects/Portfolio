// PreToolUse hook (Bash): deny `git push` of a source that is behind the local
// origin/master, or whose tree has no record from a passing in-session review
// (written by review-record).
// Fails closed: any internal error blocks the call (exit 2).
// Hooks prevent accidents; they are not a security boundary.
// Unlock (a human only): start Claude Code with PORTFOLIO_REVIEW_GATE=off.
// Specs: docs/specs/pre-push-review.md, docs/specs/merge-master-before-push.md
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { simpleCommands, unwrap } = require("./lib/shell.cjs");
const { readInput, projectDir, deny, failClosed } = require("./lib/io.cjs");

const NAME = "review-gate";
const MANY_REFS = ["--all", "--branches", "--mirror", "--tags"];

function runGit(cwd, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  return spawnSync("git", args, { cwd, env, encoding: "utf8" });
}

function git(cwd, args) {
  const result = runGit(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args[0]}: ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout.trim();
}

/** Whether src lacks a commit of the local origin/master. Never fetches. */
function behindMaster(top, src) {
  const ref = "refs/remotes/origin/master";
  const result = runGit(top, ["merge-base", "--is-ancestor", ref, src]);
  if (result.status === 0) return false;
  if (result.status === 1) return true;
  throw new Error(
    `git merge-base with origin/master: ${(result.stderr ?? "").trim()}`,
  );
}

/** The source refs a push sends. Deletions push no content. */
function pushSources(args) {
  const positional = [];
  let deleting = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg === "--delete" || /^-[nfuqv46]*d[nfuqv46]*$/.test(arg)) {
      deleting = true;
    }
    if (arg.startsWith("-")) {
      if (
        ["--repo", "--receive-pack", "--exec", "--push-option", "-o"].includes(
          arg,
        )
      ) {
        i += 1;
      }
      continue;
    }
    positional.push(arg);
  }
  if (deleting) return [];
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) return ["HEAD"];
  return refspecs
    .map((ref) => ref.replace(/^\+/, "").split(":")[0])
    .filter((src) => src !== "");
}

/** The directory git runs in after its global options; returns the rest. */
function gitDir(args, cwd) {
  let dir = cwd;
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    const opt = args[i];
    if (/^--(git-dir|work-tree)/.test(opt)) {
      throw new Error(`${opt} is not supported`);
    }
    if (opt === "-C") {
      dir = path.resolve(dir, args[i + 1] ?? "");
      i += 2;
    } else if (opt === "-c" || opt === "--namespace") {
      i += 2;
    } else {
      i += 1;
    }
  }
  return { dir, sub: args.slice(i) };
}

function main() {
  const event = readInput();
  if (event.tool_name !== "Bash") return;
  const command = event.tool_input?.command;
  if (typeof command !== "string") {
    throw new TypeError("tool_input.command is not a string");
  }
  let cwd = typeof event.cwd === "string" ? event.cwd : projectDir();
  for (const words of simpleCommands(command)) {
    const [cmd, ...args] = unwrap(words.map((w) => w.value));
    if (cmd === "cd") {
      cwd =
        cwd !== null && args.length === 1 && args[0] !== "-"
          ? path.resolve(cwd, args[0])
          : null;
      continue;
    }
    if (cmd !== "git") continue;
    const { dir, sub } = gitDir(args, cwd ?? "");
    if (sub[0] !== "push") continue;
    if (cwd === null)
      throw new Error("cd to a directory the guard cannot follow");

    const many = sub.find((a) => MANY_REFS.includes(a));
    if (many) {
      deny(
        NAME,
        `denied: git push ${many} pushes more than one ref, and each needs its own review: push one branch (git push origin <branch>).`,
      );
    }
    const sources = pushSources(sub.slice(1));
    if (sources.length === 0) continue;
    const top = git(dir, ["rev-parse", "--show-toplevel"]);
    for (const src of sources) {
      if (behindMaster(top, src)) {
        deny(
          NAME,
          `denied: ${src} is behind origin/master. Run git fetch origin master and git merge --no-edit origin/master, resolve any conflicts, run npm run check, review again, and push again.`,
        );
      }
      const tree = git(top, ["rev-parse", `${src}^{tree}`]);
      if (
        !fs.existsSync(path.join(top, ".claude", "reviews", `${tree}.json`))
      ) {
        deny(
          NAME,
          `denied: no passing in-session review of the content you are pushing (tree ${tree.slice(0, 7)}). Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.`,
        );
      }
    }
  }
}

try {
  main();
} catch (error) {
  failClosed(NAME, error);
}
