// Adds a ready PR to the merge queue: `npm run pr:queue -- <n> [--repo owner/name]`.
// Spec: docs/specs/agent-queue.md. Exit 0: queued. Exit 1: one `not queued:` line per failed
// condition. Exit 2: bad arguments or any `gh` error or odd answer. Node built-ins only.
import { execFileSync, spawnSync } from "node:child_process";

const PASSED = new Set(["success", "neutral", "skipped"]);
// Not a required check, so the queue would not wait for the image build.
const BUILD = { context: "build", integration_id: 15368 };
const MUTATION = `mutation($id: ID!, $oid: GitObjectID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $oid }) { pullRequest { number } } }`;
function fail(reason) {
  process.stderr.write(`pr-queue: ${reason.replace(/\s+/g, " ").trim()}\n`);
  process.exit(2);
}
process.on("uncaughtException", (e) => fail(`unexpected error: ${e.message}`));

// `gh api`. Any error, GraphQL `errors` included, ends the script.
function api(args, what = `gh api ${args[0]} failed`) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const r = spawnSync("gh", ["api", ...args], options);
  if (r.status !== 0) fail(`${what}: ${r.error?.message ?? r.stderr}`);
  const body = JSON.parse(r.stdout);
  if (body?.errors) fail(`${what}: ${body.errors[0]?.message}`);
  return body;
}

// Page by page: `--paginate` can stop early in cloud sessions.
function list(path, field) {
  const items = [];
  for (let page = 1; ; page++) {
    const body = api([`${path}?per_page=100&page=${page}`]);
    const found = field ? body?.[field] : body;
    if (!Array.isArray(found)) fail(`gh api ${path} did not return a list`);
    items.push(...found);
    if (found.length < 100) return items;
  }
}

// Check runs and statuses that have not passed, and demanded checks that are missing.
function checkReasons(rules, runs, statuses) {
  // A cancelled run that a newer one of the same name and app replaced is fine.
  const replaced = (run) =>
    run.conclusion === "cancelled" &&
    runs.some(
      (other) =>
        other.id > run.id &&
        other.name === run.name &&
        other.app?.id === run.app?.id &&
        PASSED.has(other.conclusion),
    );
  const reasons = [];
  for (const run of runs) {
    if (run.status !== "completed")
      reasons.push(`check "${run.name}" has not finished`);
    else if (!PASSED.has(run.conclusion) && !replaced(run))
      reasons.push(`check "${run.name}" finished as ${run.conclusion}`);
  }
  for (const { context, state } of statuses)
    if (state !== "success")
      reasons.push(`commit status "${context}" is ${state}`);
  const required = rules
    .filter((r) => r.type === "required_status_checks")
    .flatMap((r) => r.parameters.required_status_checks);
  for (const { context, integration_id: app } of [...required, BUILD]) {
    const ran = runs.some(
      (r) => r.name === context && (app == null || r.app?.id === app),
    );
    // A commit status doesn't say which app posted it.
    const posted = app == null && statuses.some((s) => s.context === context);
    if (!ran && !posted) reasons.push(`required check "${context}" is missing`);
  }
  return reasons;
}

// May this PR be queued? The reasons why not; empty when it is ready.
function notReadyReasons({ pr, rules, runs, statuses }) {
  const reasons = [];
  if (pr.state !== "open") reasons.push("the PR is closed");
  if (pr.draft) reasons.push("the PR is a draft");
  // `head.repo` is null when the fork was deleted.
  if (pr.head.repo?.full_name !== pr.base.repo.full_name)
    reasons.push("the PR is from a fork");
  if (pr.base.ref !== pr.base.repo.default_branch)
    reasons.push(`the PR targets ${pr.base.ref}, not the default branch`);
  if (!rules.some((r) => r.type === "merge_queue"))
    reasons.push("the default branch has no merge_queue rule");
  if (pr.state === "open" && pr.mergeable === false)
    reasons.push("the PR has a conflict with its base");
  const approves = (r) => r.parameters.required_approving_review_count !== 0;
  if (rules.some((r) => r.type === "pull_request" && approves(r)))
    reasons.push("approving reviews are required: a human must queue it");
  return [...reasons, ...checkReasons(rules, runs, statuses)];
}

// The repository: --repo, then the origin remote.
function resolveRepo(repo) {
  const url =
    repo ??
    execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" });
  const pattern = repo
    ? /^([\w.-]+\/[\w.-]+)$/
    : /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/;
  return (
    pattern.exec(url)?.[1] ??
    fail("cannot find the repository: pass --repo owner/name")
  );
}
const [number = "", flag, value, ...rest] = process.argv.slice(2);
const badFlag = flag !== undefined && (flag !== "--repo" || !value);
if (!/^[1-9]\d*$/.test(number) || rest.length || badFlag)
  fail("usage: pr-queue <n> [--repo owner/name]");
const repo = `repos/${resolveRepo(value)}`;
const pr = api([`${repo}/pulls/${number}`]);
const { sha } = pr.head;
if (typeof sha !== "string" || typeof pr.node_id !== "string")
  fail("unexpected pull request response");
const branch = encodeURIComponent(pr.base.repo.default_branch);
const reasons = notReadyReasons({
  pr,
  rules: list(`${repo}/rules/branches/${branch}`),
  runs: list(`${repo}/commits/${sha}/check-runs`, "check_runs"),
  statuses: list(`${repo}/commits/${sha}/status`, "statuses"),
});
if (reasons.length) {
  for (const reason of reasons)
    process.stdout.write(`pr-queue: not queued: ${reason}\n`);
  process.exit(1);
}
if (pr.mergeable !== true)
  fail("GitHub has not worked out yet whether the PR conflicts; try again");
const fields = [`query=${MUTATION}`, `id=${pr.node_id}`, `oid=${sha}`];
api(
  ["graphql", ...fields.flatMap((field) => ["-f", field])],
  `queueing #${number} failed, check the PR page`,
);
process.stdout.write(`pr-queue: queued #${number} at ${sha.slice(0, 7)}\n`);
