// `node scripts/pr-conflicts.mjs [--head <ref>] <ref>...`: would merging this
// branch (--head, default HEAD) with each open PR's head conflict? A PR already
// in this branch is skipped, as is one that conflicts with origin/master, which
// GitHub already shows. Changes no file, index or ref.
// Exit 0 no conflicts, 1 conflicts, or 2 with one line on stderr.
import { mergeTools } from "./merge-tree.mjs";

const BASE = "refs/remotes/origin/master";

/** @returns {never} */
function fail(reason) {
  process.stderr.write(`pr-conflicts: ${reason.replace(/\s*\n\s*/g, " ")}\n`);
  process.exit(2);
}

const { git, hasRef, conflicts, requireMergeTree } = mergeTools(fail);

function parseArgs(args) {
  let head = "HEAD";
  const refs = [];
  for (let i = 0; i < args.length; i++) {
    const isHead = args[i] === "--head";
    const value = isHead ? args[++i] : args[i];
    if (!value || value.startsWith("-"))
      fail("usage: pr-conflicts [--head <ref>] <ref>...");
    if (isHead) head = value;
    else refs.push(value);
  }
  return { head, refs: [...new Set(refs)] };
}

const nameOf = (ref) =>
  ref.replace(/^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/, "#$1");

function contains(head, ref) {
  const { status, stderr } = git("merge-base", "--is-ancestor", ref, head);
  if (status > 1) fail(`git merge-base failed for ${ref}: ${stderr.trim()}`);
  return status === 0;
}

const { head, refs } = parseArgs(process.argv.slice(2));
if (refs.length === 0) {
  process.stdout.write("pr-conflicts: no open PRs to check\n");
  process.exit(0);
}
requireMergeTree();
for (const ref of [BASE, head, ...refs])
  if (!hasRef(ref)) fail(`missing ref ${ref}`);

// Held back until the end, so an error prints nothing on stdout.
const skipped = [];
const found = [];
let checked = 0;
for (const ref of refs) {
  if (contains(head, ref)) continue;
  if (conflicts(BASE, ref)) {
    skipped.push(
      `${nameOf(ref)} conflicts with origin/master (GitHub shows it), skipped`,
    );
    continue;
  }
  checked++;
  const files = conflicts(head, ref);
  if (files)
    found.push(`HEAD conflicts with ${nameOf(ref)} in ${files.join(", ")}`);
}
const summary =
  found.length > 0
    ? `conflicts with ${found.length} of ${checked} open PRs`
    : `no conflicts (open PRs checked: ${checked})`;
const lines = [...skipped, ...found, summary];
process.stdout.write(lines.map((line) => `pr-conflicts: ${line}\n`).join(""));
process.exitCode = found.length > 0 ? 1 : 0;
