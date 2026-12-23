// Adds a ready PR to the merge queue: `npm run pr:queue -- <n> [--repo owner/name]`.
// Spec: docs/specs/agent-queue.md. It queues through GraphQL or, where a cloud session refuses
// that, `ccr/auto_merge`. Exit 0: queued, or already queued or set to queue. Exit 1: one
// `not queued:` line per failed condition or for a changed head commit. Exit 2: bad arguments, a
// `gh` error or odd answer (one line on stderr). Node built-ins only.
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

// `gh api`. `error` is set when the call failed, GraphQL `errors` included.
function gh(args) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const r = spawnSync("gh", ["api", ...args], options);
  let body;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    // Reported through `error`.
  }
  let error = body?.errors?.[0]?.message;
  if (r.status !== 0) error ??= r.error?.message ?? r.stderr;
  else if (body === undefined) error = "the response is not JSON";
  return { body, error, status: r.status, stderr: r.stderr };
}

// A read: any error ends the script.
function api(args) {
  const { body, error } = gh(args);
  if (error !== undefined) fail(`gh api ${args[0]} failed: ${error}`);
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
  let url = repo;
  try {
    // git's own error is dropped: the line below says what to do.
    url ??= execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    url = "";
  }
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
const rules = list(`${repo}/rules/branches/${branch}`);
const reasons = notReadyReasons({
  pr,
  rules,
  runs: list(`${repo}/commits/${sha}/check-runs`, "check_runs"),
  statuses: list(`${repo}/commits/${sha}/status`, "statuses"),
});
function done(line, code = 0) {
  process.stdout.write(`pr-queue: ${line}\n`);
  process.exit(code);
}
if (reasons.length) {
  for (const reason of reasons)
    process.stdout.write(`pr-queue: not queued: ${reason}\n`);
  if (pr.auto_merge)
    done(
      `auto-merge is already on for #${number}, so GitHub may still queue it: a human must turn it off`,
      1,
    );
  process.exit(1);
}
if (pr.mergeable !== true)
  fail("GitHub has not worked out yet whether the PR conflicts; try again");
const already = `#${number} is already queued or set to queue`;
if (pr.auto_merge) done(already);

const failed = `queueing #${number} failed, check the PR page`;
// Ends the script if the head commit is no longer the one checked, or cannot be read.
function checkHead(error) {
  const now = gh([`${repo}/pulls/${number}`]);
  const head = now.body?.head?.sha;
  if (now.error !== undefined || typeof head !== "string")
    fail(
      `${failed}: ${error} (reading the PR again failed too: ${now.error ?? "unexpected response"})`,
    );
  if (head !== sha) done("not queued: head commit changed while checking", 1);
}

const fields = [`query=${MUTATION}`, `id=${pr.node_id}`, `oid=${sha}`];
let sent = gh(["graphql", ...fields.flatMap((field) => ["-f", field])]);
// Cloud sessions refuse GraphQL. Only that refusal falls back: after a timeout or a 5xx, the first
// call may have worked. This route takes no head commit, so it is read again first.
if (sent.status !== 0 && sent.stderr.includes("(HTTP 403)")) {
  checkHead(sent.error);
  const queue = rules.find((r) => r.type === "merge_queue");
  const method = queue.parameters.merge_method.toLowerCase();
  const path = `${repo}/pulls/${number}/ccr/auto_merge`;
  sent = gh(["-X", "PUT", path, "-f", `merge_method=${method}`]);
}
if (sent.error !== undefined) {
  if (/already\b.*\bqueue/i.test(sent.error)) done(already);
  checkHead(sent.error);
  fail(`${failed}: ${sent.error}`);
}
done(`queued #${number} at ${sha.slice(0, 7)}`);
