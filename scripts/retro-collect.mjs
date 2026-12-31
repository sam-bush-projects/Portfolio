// Summarizes the PRs merged in a date window, for the monthly retro.
// Read-only: every GitHub call is a `gh api` GET.
// Usage: npm run retro:collect -- --since YYYY-MM-DD [--until YYYY-MM-DD] [--repo owner/name] [--json]
// Exit: 0 ok, 1 a gh call failed, 2 bad arguments. Spec: docs/specs/learning-loop.md
// What counts as a human commit and a red run: docs/specs/retro-collect-accuracy.md
import { spawnSync } from "node:child_process";
import { coreLines } from "./core-lines.mjs";

const USAGE =
  "usage: npm run retro:collect -- --since YYYY-MM-DD [--until YYYY-MM-DD] [--repo owner/name] [--json]";
const PER_PAGE = 100;
const RED = new Set(["failure", "timed_out", "action_required"]);
const AGENT_TRAILER = /^(Claude-Session:|Co-Authored-By: Claude\b)/im;
const AGENT_AUTHORS = ["noreply@anthropic.com"];
// The Claude GitHub App, which conflict-autofix commits as; the number varies.
const AGENT_APP = /^\d+\+claude\[bot\]@users\.noreply\.github\.com$/i;
// Dependabot and other bots, whose commits are nobody's hand work.
const BOT_EMAIL = /\[bot\]@users\.noreply\.github\.com$/i;
// A title that only records a result, such as "docs(specs): record AC-9".
const FOLLOW_UP = /^(?:[a-z]+(?:\([^)]*\))?!?:\s*)?record\b/i;

// Inline code, or an HTML comment (also closed by --!>, or never). Matching
// both in one pass keeps a comment mark inside code from opening a comment.
const CODE_OR_COMMENT = /(`+)[^`\n]*\1|<!--[\s\S]*?(?:--!?>|$)/g;
const REVIEW_LINE = /^[ \t]*(?:[-*+][ \t]+)?Reviewer \(in session\):(.*)$/m;

class UsageError extends Error {}
class GhError extends Error {}

function parseDate(value, flag) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) {
    throw new UsageError(`${flag} must be YYYY-MM-DD`);
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new UsageError(`${flag} is not a real date: ${value}`);
  }
  return date;
}

function parseArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") opts.json = true;
    else if (["--since", "--until", "--repo"].includes(arg)) {
      if (i + 1 >= argv.length) throw new UsageError(`${arg} needs a value`);
      opts[arg.slice(2)] = argv[(i += 1)];
    } else throw new UsageError(`unknown argument: ${arg}`);
  }
  if (!opts.since) throw new UsageError("--since is required");
  const since = parseDate(opts.since, "--since");
  const until = opts.until ? parseDate(opts.until, "--until") : null;
  if (until && until < since) throw new UsageError("--until is before --since");
  return {
    json: opts.json,
    since,
    sinceText: opts.since,
    // The end is exclusive: the day after --until, or now.
    end: until ? new Date(until.getTime() + 86_400_000) : new Date(),
    untilText: opts.until ?? new Date().toISOString().slice(0, 10),
    repo: opts.repo ?? process.env.GITHUB_REPOSITORY ?? originRepo(),
  };
}

function originRepo() {
  const r = spawnSync("git", ["remote", "get-url", "origin"], {
    encoding: "utf8",
  });
  const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\s*$/.exec(
    r.stdout ?? "",
  );
  if (!m)
    throw new UsageError(
      "no --repo, GITHUB_REPOSITORY or GitHub origin remote",
    );
  return m[1];
}

/** One `gh api` GET. Throws GhError naming the endpoint. */
function ghGet(route, params = {}) {
  const query = new URLSearchParams(params).toString();
  const endpoint = query ? `${route}?${query}` : route;
  const r = spawnSync("gh", ["api", "-X", "GET", endpoint], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) {
    const reason = (r.stderr || r.error?.message || "").trim().split("\n")[0];
    throw new GhError(`gh api ${route} failed: ${reason}`);
  }
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new GhError(`gh api ${route} returned invalid JSON`);
  }
}

/** Every item of a paged endpoint. `pick` gets the list from a page. */
function* paged(route, params = {}, pick = (page) => page) {
  for (let page = 1; ; page += 1) {
    const items = pick(ghGet(route, { ...params, per_page: PER_PAGE, page }));
    yield items;
    if (items.length < PER_PAGE) return;
  }
}

function all(route, params, pick) {
  return [...paged(route, params, pick)].flat();
}

function mergedPulls(repo, since, end) {
  const found = [];
  const pages = paged(`repos/${repo}/pulls`, {
    state: "closed",
    sort: "updated",
    direction: "desc",
  });
  for (const page of pages) {
    for (const pr of page) {
      const merged = pr.merged_at ? new Date(pr.merged_at) : null;
      if (merged && merged >= since && merged < end) found.push(pr);
    }
    // Sorted by update time: once a whole page is older than the window, stop.
    if (page.length && page.every((pr) => new Date(pr.updated_at) < since))
      break;
  }
  return found.sort((a, b) => a.number - b.number);
}

/** A description without its HTML comments. */
function shownText(body) {
  let text = "";
  let from = 0;
  for (const match of body.matchAll(CODE_OR_COMMENT)) {
    if (!match[0].startsWith("<!--")) continue;
    text += body.slice(from, match.index);
    from = match.index + match[0].length;
  }
  return text + body.slice(from);
}

/** Review rounds the description states, or null when it states none. */
function statedRounds(body) {
  const line = REVIEW_LINE.exec(shownText(body ?? ""))?.[1].trim();
  if (line === undefined) return null;
  if (/^not run\b/i.test(line)) return 0;
  // `slice 1 round 2` is round 2, not a count of 1.
  const found = [
    ...line.matchAll(/\bround (\d+)|\b(\d+) rounds\b|\b(1) round\b(?! \d)/gi),
  ];
  if (!found.length) return null;
  return Math.max(...found.map((m) => Number(m[1] ?? m[2] ?? m[3])));
}

function summarize(repo, pr) {
  const commits = all(`repos/${repo}/pulls/${pr.number}/commits`);
  const isAgent = commits.map(
    (c) =>
      AGENT_TRAILER.test(c.commit?.message ?? "") ||
      AGENT_AUTHORS.includes((c.commit?.author?.email ?? "").toLowerCase()) ||
      AGENT_APP.test(c.commit?.author?.email ?? ""),
  );
  // Neither a merge nor a bot's commit is a fix by hand.
  const isHuman = commits.map(
    (c, i) =>
      !isAgent[i] &&
      (c.parents?.length ?? 0) < 2 &&
      !BOT_EMAIL.test(c.commit?.author?.email ?? ""),
  );
  const agentSeen = isAgent.map((_, i) => isAgent.slice(0, i).some(Boolean));
  const humanAfterAgent = isHuman.some((human, i) => human && agentSeen[i]);

  let ciCommits = 0;
  let ciRuns = 0;
  let redRuns = 0;
  for (const c of commits) {
    const runs = all(
      `repos/${repo}/commits/${c.sha}/check-runs`,
      {},
      (p) => p.check_runs ?? [],
    );
    if (runs.length) ciCommits += 1;
    ciRuns += runs.length;
    redRuns += runs.filter((r) => RED.has(r.conclusion)).length;
  }

  const issueComments = all(`repos/${repo}/issues/${pr.number}/comments`);
  const reviewComments = all(`repos/${repo}/pulls/${pr.number}/comments`);
  const isBot = (c) => c.user?.type === "Bot";
  const reviewRounds = statedRounds(pr.body);
  const botComments = [...issueComments, ...reviewComments].filter(
    isBot,
  ).length;

  // GitHub's counts include whitespace-only changes, which slice:size ignores.
  const files = all(`repos/${repo}/pulls/${pr.number}/files`).map((f) => ({
    path: f.filename,
    added: f.additions,
    deleted: f.deletions,
  }));

  const needsLook = [];
  if (humanAfterAgent) needsLook.push("human commit after an agent commit");
  if (redRuns > 1) needsLook.push(`${redRuns} red CI runs`);
  if (reviewRounds > 2) needsLook.push(`${reviewRounds} review rounds`);
  if (FOLLOW_UP.test(pr.title)) needsLook.push("follow-up PR");

  return {
    number: pr.number,
    title: pr.title,
    merged_at: pr.merged_at,
    agent_commits: isAgent.filter(Boolean).length,
    human_commits: isHuman.filter(Boolean).length,
    ci_commits: ciCommits,
    ci_runs: ciRuns,
    red_runs: redRuns,
    review_rounds: reviewRounds,
    bot_comments: botComments,
    core_lines: coreLines(files),
    needs_look: needsLook,
  };
}

function totals(prs) {
  const sum = (key) => prs.reduce((n, p) => n + p[key], 0);
  return {
    prs: prs.length,
    agent_commits: sum("agent_commits"),
    human_commits: sum("human_commits"),
    ci_commits: sum("ci_commits"),
    ci_runs: sum("ci_runs"),
    red_runs: sum("red_runs"),
    // sum() adds an unknown (null) as 0; it is counted apart.
    review_rounds: sum("review_rounds"),
    review_rounds_unknown: prs.filter((p) => p.review_rounds === null).length,
    bot_comments: sum("bot_comments"),
    needs_look: prs.filter((p) => p.needs_look.length).length,
  };
}

// Escape backslashes first, then pipes, so a title can't break its table row.
const cell = (text) =>
  String(text)
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ");

function markdown(report) {
  const { window, repo, totals: t, prs } = report;
  const lines = [
    `# Retro data: ${repo}, ${window.since} to ${window.until}`,
    "",
  ];
  if (!prs.length)
    return [...lines, "No merged PRs in this window.", ""].join("\n");
  const unknown = t.review_rounds_unknown;
  const stateNone = unknown
    ? ` (${unknown} ${unknown === 1 ? "PR states" : "PRs state"} none)`
    : "";
  lines.push(
    `**Totals:** ${t.prs} PRs, ${t.agent_commits} agent and ${t.human_commits} human commits, ` +
      `${t.ci_runs} CI runs on ${t.ci_commits} commits (${t.red_runs} red), ` +
      `${t.review_rounds} review rounds${stateNone}, ${t.bot_comments} bot comments, ${t.needs_look} need a look.`,
    "",
    "| PR | Title | Agent commits | Human commits | CI commits | CI runs | Red runs | Review rounds | Bot comments | Core lines | Needs a look |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const p of prs) {
    lines.push(
      `| #${p.number} | ${cell(p.title)} | ${p.agent_commits} | ${p.human_commits} | ${p.ci_commits} | ` +
        `${p.ci_runs} | ${p.red_runs} | ${p.review_rounds ?? "?"} | ${p.bot_comments} | ${p.core_lines} | ${p.needs_look.length ? "yes" : ""} |`,
    );
  }
  lines.push("", "## Needs a look", "");
  const flagged = prs.filter((p) => p.needs_look.length);
  if (!flagged.length) lines.push("Nothing flagged.");
  for (const p of flagged)
    lines.push(`- #${p.number} ${cell(p.title)}: ${p.needs_look.join("; ")}`);
  lines.push("");
  return lines.join("\n");
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`retro-collect: ${error.message}\n${USAGE}\n`);
    return 2;
  }
  try {
    const prs = mergedPulls(opts.repo, opts.since, opts.end).map((pr) =>
      summarize(opts.repo, pr),
    );
    const report = {
      window: { since: opts.sinceText, until: opts.untilText },
      repo: opts.repo,
      totals: totals(prs),
      prs,
    };
    process.stdout.write(
      opts.json ? `${JSON.stringify(report, null, 2)}\n` : markdown(report),
    );
    return 0;
  } catch (error) {
    if (!(error instanceof GhError)) throw error;
    process.stderr.write(`retro-collect: ${error.message}\n`);
    return 1;
  }
}

try {
  process.exitCode = main();
} catch (error) {
  process.stderr.write(`retro-collect: ${error?.stack ?? error}\n`);
  process.exitCode = 1;
}
