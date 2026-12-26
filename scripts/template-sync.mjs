// Lists the template PRs not ported here: `node scripts/template-sync.mjs [--repo owner/name] [--ledger <path>]`.
// Reads the ledger (default docs/template-sync.md) and prints the template's PRs merged on or after
// its `Since:` date that have no ledger row and no `template-sync` issue here, oldest first.
// Read-only (GET calls); `--open` is not built yet. Exit 0: the list, or up to date. Exit 1: any
// error, as one line on stderr. Spec: docs/specs/template-sync.md. Node built-ins only.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const STATUSES = ["ported", "adapted", "skipped", "pending"];
const NAME = /^[\w.-]+\/[\w.-]+$/;

function die(reason) {
  process.stderr.write(
    `template-sync: ${reason.replace(/\s+/g, " ").trim()}\n`,
  );
  process.exit(1);
}
process.on("uncaughtException", (e) => die(e.message));

function parseArgs(argv) {
  const args = { ledger: "docs/template-sync.md" };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--open") args.open = true;
    else if (flag === "--repo" || flag === "--ledger") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) die(`${flag} needs a value`);
      args[flag.slice(2)] = value;
    } else die(`unknown argument ${flag}`);
  }
  return args;
}

function readLedger(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    die(`cannot read the ledger ${path}: ${e.code ?? e.message}`);
  }
  const upstream = /^Upstream:[ \t]*(\S+)\s*$/m.exec(text)?.[1];
  if (!NAME.test(upstream ?? ""))
    die(`${path} has no "Upstream: owner/name" line`);
  const since = /^Since:[ \t]*(\d{4}-\d{2}-\d{2})\s*$/m.exec(text)?.[1];
  const time = Date.parse(`${since}T00:00:00Z`);
  // An impossible day such as 02-30 rolls over, so compare it with what was written.
  if (Number.isNaN(time) || !new Date(time).toISOString().startsWith(since))
    die(`${path} needs a "Since: YYYY-MM-DD" line with a real date`);
  const rows = new Set();
  for (const [, pr, cell] of text.matchAll(
    /^[ \t]*\|[ \t]*#(\d+)[ \t]*\|([^|\n]*)/gm,
  )) {
    const status = cell.trim();
    if (!STATUSES.includes(status))
      die(`${path}: #${pr} has unknown status "${status}"`);
    rows.add(Number(pr));
  }
  return { upstream, since, rows };
}

// --repo, then GITHUB_REPOSITORY, then the origin remote.
function resolveRepo(flag) {
  let repo = flag ?? process.env.GITHUB_REPOSITORY;
  if (!repo) {
    let url;
    try {
      url = execFileSync("git", ["remote", "get-url", "origin"], {
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch {
      die("no origin remote: pass --repo owner/name");
    }
    repo = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/.exec(url)?.[1];
  }
  return NAME.test(repo ?? "")
    ? repo
    : die("cannot find the repository: pass --repo owner/name");
}

function get(path) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const r = spawnSync("gh", ["api", path], options);
  if (r.error?.code === "ENOENT") die(`gh not found, cannot call ${path}`);
  if (r.status !== 0)
    die(`gh api ${path} failed: ${r.error?.message ?? r.stderr}`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return die(`gh api ${path} did not return JSON`);
  }
}
const expect = (ok, path) =>
  ok || die(`gh api ${path} returned an unexpected shape`);

// Page by page, until a short page or one that `done` says is the last needed.
function list(path, done = () => false) {
  const items = [];
  for (let page = 1; ; page++) {
    const url = `${path}&per_page=100&page=${page}`;
    const batch = get(url);
    expect(Array.isArray(batch) && batch.every((x) => x?.title != null), url);
    items.push(...batch);
    if (batch.length < 100 || done(batch)) return items;
  }
}

const args = parseArgs(process.argv.slice(2));
if (args.open) die("--open is not built yet");
const { upstream, since, rows } = readLedger(args.ledger);
const repo = resolveRepo(args.repo);

const template = `repos/${upstream}`;
const branch = get(template)?.default_branch;
expect(typeof branch === "string", template);
// Newest update first, and a merge is an update: after a page last updated wholly before
// Since, no later page has a PR merged since.
const pulls = list(
  `${template}/pulls?state=closed&base=${encodeURIComponent(branch)}&sort=updated&direction=desc`,
  (batch) => batch.every((pr) => pr.updated_at?.slice(0, 10) < since),
);
const issues = list(`repos/${repo}/issues?labels=template-sync&state=all`);

const todo = pulls
  .filter((pr) => pr.merged_at?.slice(0, 10) >= since && !rows.has(pr.number))
  .filter(
    (pr) => !issues.some((i) => i.title.endsWith(`(${upstream}#${pr.number})`)),
  )
  .sort(
    (a, b) => a.merged_at.localeCompare(b.merged_at) || a.number - b.number,
  );

for (const pr of todo)
  process.stdout.write(
    `- #${pr.number} ${pr.title} (merged ${pr.merged_at.slice(0, 10)}): ${pr.html_url}\n`,
  );
if (!todo.length)
  process.stdout.write(`template-sync: up to date with ${upstream}\n`);
