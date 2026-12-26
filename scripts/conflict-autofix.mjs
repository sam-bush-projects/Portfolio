// `node scripts/conflict-autofix.mjs --list [--only <n>] < prs.json`: the open
// PRs that conflict with origin/master and may be fixed, as JSON on stdout.
// Stdin is GitHub's list of open PRs, each head fetched as origin/pr/<n>.
// Changes no file or ref. Exit 0, or 2 with one line on stderr.
import { readFileSync } from "node:fs";
import { mergeTools } from "./merge-tree.mjs";

const MAX_PRS = 5;
const BASE = "refs/remotes/origin/master";
const SKIP_LABELS = ["conflict-autofix-failed", "no-conflict-autofix"];
const SAFE_BRANCH = /^(?!refs\/|-)[A-Za-z0-9._/-]+$/;

/** @returns {never} */
function fail(reason) {
  process.stderr.write(
    `conflict-autofix: ${reason.replace(/\s*\n\s*/g, " ")}\n`,
  );
  process.exit(2);
}

const { git, hasRef, conflicts, requireMergeTree } = mergeTools(fail);

function related(ref) {
  const { status, stderr } = git("merge-base", BASE, ref);
  if (status > 1) fail(`git merge-base failed for ${ref}: ${stderr.trim()}`);
  return status === 0;
}

function skipReason(pr, only) {
  if (only !== undefined && pr.number !== only) return `not PR ${only}`;
  // head.repo is null when the fork is deleted.
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) return "from a fork";
  if (pr.user?.login === "dependabot[bot]") return "by Dependabot";
  if (pr.draft && only === undefined) return "draft";
  if (pr.auto_merge) return "auto-merge is on";
  const label = pr.labels.find((l) => SKIP_LABELS.includes(l.name));
  if (label) return `labelled ${label.name}`;
  if (!SAFE_BRANCH.test(pr.head.ref)) return "unsafe branch name";
  return null;
}

function readPrs() {
  try {
    const prs = JSON.parse(readFileSync(0, "utf8"));
    const valid = (pr) =>
      Number.isSafeInteger(pr.number) &&
      pr.number > 0 &&
      typeof pr.head.ref === "string" &&
      typeof pr.base.repo.full_name === "string" &&
      Array.isArray(pr.labels);
    if (Array.isArray(prs) && prs.every(valid))
      return prs.sort((a, b) => a.number - b.number);
  } catch {
    // Reported below, like any other input of the wrong shape.
  }
  fail("stdin is not GitHub's list of pull requests");
}

const [mode, flag, value, ...rest] = process.argv.slice(2);
const onlyGiven = flag === "--only" && /^[1-9]\d*$/.test(value ?? "");
if (mode !== "--list" || (flag !== undefined && !onlyGiven) || rest.length > 0)
  fail("usage: conflict-autofix --list [--only <n>] < prs.json");
const only = onlyGiven ? Number(value) : undefined;

requireMergeTree();
if (!hasRef(BASE)) fail(`missing ref ${BASE}`);

// Held back until the end, so an error prints exactly one line.
const notes = [];
const found = [];
const prs = readPrs();
if (only !== undefined && !prs.some((pr) => pr.number === only))
  notes.push(`PR ${only} skipped: not in the list of open PRs`);
for (const pr of prs) {
  const { number } = pr;
  const reason = skipReason(pr, only);
  if (reason) {
    notes.push(`PR ${number} skipped: ${reason}`);
    continue;
  }
  const ref = `refs/remotes/origin/pr/${number}`;
  if (!hasRef(ref)) fail(`missing ref ${ref}`);
  if (!related(ref)) {
    notes.push(`PR ${number} skipped: no history in common with master`);
    continue;
  }
  const files = conflicts(BASE, ref);
  if (files) found.push({ number, branch: pr.head.ref, files });
}
const left = found.length - MAX_PRS;
if (left > 0) notes.push(`${left} more conflicting PRs left for the next run`);
process.stderr.write(notes.map((n) => `conflict-autofix: ${n}\n`).join(""));
process.stdout.write(`${JSON.stringify(found.slice(0, MAX_PRS))}\n`);
