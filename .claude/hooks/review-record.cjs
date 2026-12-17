// SubagentStop hook (reviewer): when the reviewer's report passes (no blocking
// findings, `npm run check: pass`), record the working tree's hash in
// .claude/reviews/<tree>.json so review-gate lets a push of exactly that
// content through. Otherwise warn. Always exits 0.
// Hooks prevent accidents; they are not a security boundary.
// Spec: docs/specs/pre-push-review.md
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readInput, warn } = require("./lib/io.cjs");

const NAME = "review-record";
const BLOCKING_LINE = /^\s*Blocking:/m;

/** Run git with no inherited GIT_* variables. */
function git(cwd, args, extraEnv = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const result = spawnSync("git", args, {
    cwd,
    env: { ...env, ...extraEnv },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`git ${args[0]}: ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout.trim();
}

/** Read a reviewer report: {pass: true} or {pass: false, reason}. */
function parseReport(text) {
  if (typeof text !== "string" || !BLOCKING_LINE.test(text)) {
    return { pass: false, reason: "no report found" };
  }
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^\s*Blocking:/.test(line));
  const findings = [];
  const inline = lines[start].replace(/^\s*Blocking:/, "").trim();
  if (inline) findings.push(inline);
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(Should-fix:|Nit:|AC\s*→)/.test(line)) break;
    // Any non-empty line counts, with or without a list marker (fails closed).
    const item = line.replace(/^\s*(?:[-*]|\d+\.)(?:\s+|$)/, "").trim();
    if (item) findings.push(item);
  }
  if (findings.some((finding) => !/^none\.?$/i.test(finding))) {
    return { pass: false, reason: "blocking findings" };
  }
  const check = /^\s*npm run check:\s*(\S+)/m.exec(text);
  if (!check || !/^pass\b/i.test(check[1])) {
    return { pass: false, reason: "check failed" };
  }
  return { pass: true };
}

/** The `message` of the last SubagentHandback tool call in a JSONL transcript. */
function handbackReport(file) {
  if (!file) return undefined;
  let lines;
  try {
    lines = fs.readFileSync(file, "utf8").split("\n");
  } catch {
    return undefined;
  }
  let found;
  for (const line of lines) {
    try {
      const content = JSON.parse(line)?.message?.content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (
          block?.type === "tool_use" &&
          block.name === "SubagentHandback" &&
          typeof block.input?.message === "string"
        ) {
          found = block.input.message;
        }
      }
    } catch {
      // A damaged line is skipped.
    }
  }
  return found;
}

/** The hash of the working tree, built in a temporary index. */
function snapshotTree(cwd) {
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-index-"));
  try {
    const env = { GIT_INDEX_FILE: path.join(dir, "index") };
    git(top, ["read-tree", "HEAD"], env);
    git(top, ["add", "-A"], env);
    return {
      top,
      tree: git(top, ["write-tree"], env),
      head: git(top, ["rev-parse", "HEAD"]),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function record(event) {
  if (event.agent_type !== "reviewer") {
    return `${NAME}: not recorded: not the reviewer`;
  }
  const message = event.last_assistant_message;
  const text =
    typeof message === "string" && BLOCKING_LINE.test(message)
      ? message
      : (handbackReport(event.agent_transcript_path) ?? message);
  const report = parseReport(text);
  if (!report.pass) return `${NAME}: not recorded: ${report.reason}`;
  const { top, tree, head } = snapshotTree(
    typeof event.cwd === "string" ? event.cwd : process.cwd(),
  );
  const reviews = path.join(top, ".claude", "reviews");
  fs.mkdirSync(reviews, { recursive: true });
  const data = {
    tree,
    head,
    agent_id: event.agent_id ?? null,
    recorded_at: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(reviews, `${tree}.json`),
    `${JSON.stringify(data, null, 2)}\n`,
  );
  return null;
}

try {
  const problem = record(readInput());
  if (problem) warn(problem);
} catch (error) {
  warn(`${NAME}: not recorded: ${error?.message ?? error}`);
}
