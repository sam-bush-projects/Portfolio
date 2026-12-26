// `node scripts/pr-conflicts.mjs [--head <ref>] <ref>...`: would merging this
// branch (--head, default HEAD) with each open PR's head conflict? A PR already
// in this branch is skipped, as is one that conflicts with origin/master, which
// GitHub already shows. Changes no file, index or ref.
// Exit 0 no conflicts, 1 conflicts, or 2 with one line on stderr.
// `--all --json <ref>...` checks every pair of refs instead and prints the
// comment for each, for .github/workflows/pr-conflicts.yml. It exits 0 or 2.
import { mergeTools } from "./merge-tree.mjs";

const BASE = "refs/remotes/origin/master";

/** @returns {never} */
function fail(reason) {
  process.stderr.write(`pr-conflicts: ${reason.replace(/\s*\n\s*/g, " ")}\n`);
  process.exit(2);
}

const { git, hasRef, conflicts, requireMergeTree } = mergeTools(fail);

function parseArgs(args) {
  const usage =
    "usage: pr-conflicts [--head <ref>] <ref>... | --all --json <ref>...";
  let head;
  let all = false;
  let json = false;
  const refs = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--all") all = true;
    else if (args[i] === "--json") json = true;
    else {
      const isHead = args[i] === "--head";
      const value = isHead ? args[++i] : args[i];
      if (!value || value.startsWith("-")) fail(usage);
      if (isHead) head = value;
      else refs.push(value);
    }
  }
  if (all !== json || (all && head !== undefined)) fail(usage);
  return { head: head ?? "HEAD", all, refs: [...new Set(refs)] };
}

const nameOf = (ref) =>
  ref.replace(/^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/, "#$1");

function contains(head, ref) {
  const { status, stderr } = git("merge-base", "--is-ancestor", ref, head);
  if (status > 1) fail(`git merge-base failed for ${ref}: ${stderr.trim()}`);
  return status === 0;
}

function requireRefs(wanted) {
  requireMergeTree();
  for (const ref of wanted) if (!hasRef(ref)) fail(`missing ref ${ref}`);
}

// Text safe in a Markdown table cell.
const cell = (text) => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");

// A path as a code span, so it is not rendered as Markdown or a mention.
function code(path) {
  const text = path.replace(/[\r\n]+/g, " ");
  const runs = (text.match(/`+/g) ?? []).map((run) => run.length);
  const fence = "`".repeat(Math.max(0, ...runs) + 1);
  const pad = runs.length > 0 ? " " : "";
  return `${fence}${pad}${cell(text)}${pad}${fence}`;
}

// A longer list could pass GitHub's size limit for a comment.
function fileList(files) {
  const shown = files.slice(0, 10).map(code).join(", ");
  return files.length > 10 ? `${shown}, +${files.length - 10} more` : shown;
}

// The --all --json report: a comment for each ref that conflicts with another.
function checkAll(refs) {
  if (refs.length > 0) requireRefs([BASE, ...refs]);
  const key = (ref) => nameOf(ref).replace(/^#/, "");
  const mainConflicts = [];
  const live = [];
  for (const ref of refs) {
    if (conflicts(BASE, ref)) mainConflicts.push(key(ref));
    else live.push(ref);
  }
  const rows = new Map();
  const addRow = (ref, other, files) => {
    const row = `| ${cell(nameOf(other))} | ${fileList(files)} |`;
    rows.set(ref, [...(rows.get(ref) ?? []), row]);
  };
  for (const [i, a] of live.entries()) {
    for (const b of live.slice(i + 1)) {
      // A stacked pair needs no check: merging a commit with its ancestor is clean.
      const files = conflicts(a, b);
      if (!files) continue;
      addRow(a, b, files);
      addRow(b, a, files);
    }
  }
  const comments = {};
  for (const [ref, lines] of rows) {
    const table = ["| PR | Files |", "| --- | --- |", ...lines].join("\n");
    const advice = "Whichever merges second merges master again.";
    comments[key(ref)] = `<!-- pr-conflicts -->\n\n${table}\n\n${advice}`;
  }
  return { mainConflicts, comments };
}

const { head, all, refs } = parseArgs(process.argv.slice(2));
if (all) {
  process.stdout.write(`${JSON.stringify(checkAll(refs))}\n`);
  process.exit(0);
}
if (refs.length === 0) {
  process.stdout.write("pr-conflicts: no open PRs to check\n");
  process.exit(0);
}
requireRefs([BASE, head, ...refs]);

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
