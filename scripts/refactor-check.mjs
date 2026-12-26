#!/usr/bin/env node
// Guards the refactor step:
// `npm run refactor:check -- --start | <tree> | --undo <tree>`.
// `--start` prints the hash of the working tree (untracked files included).
// `<tree>` compares that snapshot with the files now. Neither changes the files
// or the index. `--undo <tree>` puts the files back to the snapshot and leaves
// the index and ignored files alone.
// Exit codes: 0 fine; 1 a protected file (what agent-scope denies the
// refactorer) was changed, added or deleted; 2 wrong arguments, an unknown hash,
// a git error or a file that can't be restored, with one `refactor-check:` line
// on stderr.
// Blind spot: a file that git ignores is in no snapshot, so a change to it is
// not reported or undone.
// Node built-ins only.
// Spec: docs/specs/refactor-step.md
import { lstatSync, mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import gitLib from "../.claude/hooks/lib/git.cjs";
import scopePaths from "../.claude/hooks/lib/scope-paths.cjs";

const { git, snapshotTree } = gitLib;
const { isRefactorProtected } = scopePaths;

const USAGE = "usage: refactor-check --start | <tree> | --undo <tree>";

/** A full hash of a tree object, or an error. */
function checkTree(hash) {
  const isHash = /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(hash);
  if (!isHash || git(process.cwd(), ["cat-file", "-t", hash]) !== "tree") {
    throw new Error(`not a tree hash: ${JSON.stringify(hash)}`);
  }
  return hash;
}

/** The files that differ between `tree` and the working tree now. */
function changes(tree) {
  const now = snapshotTree(process.cwd());
  // `<status>\0<path>\0` per file.
  const fields = git(now.top, [
    ...["diff-tree", "-r", "--no-renames", "--name-status", "-z"],
    ...[tree, now.tree],
  ]).split("\0");
  const files = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    files.push({ added: fields[i] === "A", file: fields[i + 1] });
  }
  return { top: now.top, files };
}

/**
 * Whether writing `file` would delete an ignored file: one that sits where a
 * folder of the path must be, or inside a folder that now has the file's name.
 */
function coversIgnored(top, file) {
  const parts = file.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const prefix = parts.slice(0, i).join("/");
    const stat = lstatSync(join(top, prefix), { throwIfNoEntry: false });
    if (!stat) return false;
    // A folder on the way is fine, and so is a file at the path itself: it is
    // in the snapshot.
    if (stat.isDirectory() !== (i === parts.length)) continue;
    const list = ["ls-files", "-o", "-i", "--exclude-standard", "-z", "--"];
    return git(top, ["--literal-pathspecs", ...list, prefix]) !== "";
  }
  return false;
}

/** Remove a file and the folders that leaves empty. */
function removeFile(top, file) {
  rmSync(join(top, file), { force: true });
  for (let dir = dirname(file); dir !== "."; dir = dirname(dir)) {
    try {
      rmdirSync(join(top, dir));
    } catch {
      return; // not empty
    }
  }
}

const isIgnoreFile = (file) => /(^|\/)\.gitignore$/.test(file);

/** Put the files back to `tree`, or throw naming each one that isn't. */
function undo(tree) {
  const dir = mkdtempSync(join(tmpdir(), "refactor-index-"));
  const env = { GIT_INDEX_FILE: join(dir, "index") };
  const restored = new Set();
  const failed = new Map(); // path -> reason
  const putBack = (top, { added, file }) => {
    try {
      if (added) removeFile(top, file);
      else if (coversIgnored(top, file)) {
        throw new Error("an ignored file is in the way");
      } else git(top, ["checkout-index", "-f", "--", file], env);
      restored.add(file);
    } catch (error) {
      failed.set(file, error.message.split("\n")[0]);
    }
  };
  try {
    const first = changes(tree);
    git(first.top, ["read-tree", tree], env);
    // Ignore rules go first: a changed .gitignore must not make an ignored file
    // look added.
    const rules = first.files.filter((c) => isIgnoreFile(c.file));
    const others = first.files.filter((c) => !c.added && !isIgnoreFile(c.file));
    for (const change of [...rules, ...others]) putBack(first.top, change);
    // Remove nothing more if a restore failed: the ignore rules may be wrong.
    if (failed.size === 0) {
      const next = changes(tree);
      for (const change of next.files.filter((c) => c.added)) {
        putBack(next.top, change);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (failed.size === 0) {
    for (const { file } of changes(tree).files) {
      failed.set(file, "still differs from the snapshot");
    }
  }
  if (failed.size > 0) {
    const named = [...failed].map(([file, reason]) => `${file} (${reason})`);
    throw new Error(`could not restore ${named.join("; ")}`);
  }
  console.log(`refactor-check: restored ${restored.size} files`);
}

/** Report how the files now differ from `tree`; returns the exit code. */
function compare(tree) {
  const { top, tree: now } = snapshotTree(process.cwd());
  // One "<added>\t<deleted>\t<path>" record per file.
  const changes = git(top, [
    ...["diff-tree", "-r", "--no-renames", "--numstat", "-z"],
    ...[tree, now],
  ])
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const [plus, minus, ...name] = record.split("\t");
      return { plus, minus, file: name.join("\t") };
    });

  const touched = changes.map((c) => c.file).filter(isRefactorProtected);
  for (const file of touched) {
    console.log(`refactor-check: protected file changed: ${file}`);
  }
  if (touched.length > 0) return 1;

  let added = 0;
  let deleted = 0;
  for (const { plus, minus } of changes) {
    added += Number(plus) || 0; // a binary file shows "-"
    deleted += Number(minus) || 0;
  }
  console.log(
    `refactor-check: ${changes.length} files changed, +${added} -${deleted}`,
  );
  return 0;
}

try {
  const [arg, ...rest] = process.argv.slice(2);
  if (arg === "--undo" && rest.length === 1) undo(checkTree(rest[0]));
  else if (arg === undefined || rest.length > 0) throw new Error(USAGE);
  else if (arg === "--start") console.log(snapshotTree(process.cwd()).tree);
  else if (arg.startsWith("-")) throw new Error(USAGE);
  else process.exitCode = compare(checkTree(arg));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`refactor-check: ${message.split("\n")[0]}`);
  process.exitCode = 2;
}
