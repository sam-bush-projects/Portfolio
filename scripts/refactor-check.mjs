#!/usr/bin/env node
// Guards the refactor step: `npm run refactor:check -- --start | <tree>`.
// `--start` prints the hash of the working tree (untracked files included).
// `<tree>` compares that snapshot with the files now. Neither changes the files
// or the index.
// Exit codes: 0 fine; 1 a protected file (what agent-scope denies the
// refactorer) was changed, added or deleted; 2 wrong arguments, an unknown hash
// or a git error, with one `refactor-check:` line on stderr.
// Blind spot: a file that git ignores is in no snapshot, so a change to it is
// not reported.
// Node built-ins only.
// Spec: docs/specs/refactor-step.md
import gitLib from "../.claude/hooks/lib/git.cjs";
import scopePaths from "../.claude/hooks/lib/scope-paths.cjs";

const { git, snapshotTree } = gitLib;
const { isRefactorProtected } = scopePaths;

const USAGE = "usage: refactor-check --start | <tree>";

/** A full hash of a tree object, or an error. */
function checkTree(hash) {
  const isHash = /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(hash);
  if (!isHash || git(process.cwd(), ["cat-file", "-t", hash]) !== "tree") {
    throw new Error(`not a tree hash: ${JSON.stringify(hash)}`);
  }
  return hash;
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
  if (arg === undefined || rest.length > 0) throw new Error(USAGE);
  if (arg === "--start") console.log(snapshotTree(process.cwd()).tree);
  else if (arg.startsWith("-")) throw new Error(USAGE);
  else process.exitCode = compare(checkTree(arg));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`refactor-check: ${message.split("\n")[0]}`);
  process.exitCode = 2;
}
