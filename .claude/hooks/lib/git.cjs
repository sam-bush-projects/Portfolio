// Git helpers shared by review-record and scripts/refactor-check.mjs.
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/** Run git with no inherited GIT_* variables. */
function git(cwd, args, extraEnv = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const result = spawnSync("git", args, {
    cwd,
    env: { ...env, ...extraEnv },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw new Error(`git ${args[0]}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const reason = (result.stderr ?? "").trim() || `exit ${result.status}`;
    throw new Error(`git ${args[0]}: ${reason}`);
  }
  return result.stdout.trim();
}

/** The hash of the working tree, built in a temporary index. */
function snapshotTree(cwd) {
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "snapshot-index-"));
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

module.exports = { git, snapshotTree };
