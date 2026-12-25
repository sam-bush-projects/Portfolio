// Ways to change the ready PR in ready.json, for harness/pr-queue.test.js.
const ready = require("./ready.json");

const PR = "repos/o/r/pulls/7";
const RULES = "repos/o/r/rules/branches/master";
const { sha } = ready[PR][0].head;
const RUNS = `repos/o/r/commits/${sha}/check-runs`;
const STATUS = `repos/o/r/commits/${sha}/status`;

const pr = (fields) => (data) => Object.assign(data[PR][0], fields);
const both =
  (...edits) =>
  (data) =>
    edits.forEach((edit) => edit(data));

const head = ready[PR][0].head;
const otherBase = pr({ base: { ...ready[PR][0].base, ref: "release" } });
const fromFork = pr({
  head: { ...head, repo: { ...head.repo, full_name: "x/r" } },
});
const fromDeletedFork = pr({ head: { ...head, repo: null } });
const rules = (data) => data[RULES][0];
const noQueue = (data) => rules(data).shift();
const approvalRequired = (data) =>
  (rules(data)[1].parameters.required_approving_review_count = 1);

/** A check run; a higher `id` is a newer run. */
const check = (id, conclusion, name = "lint", app = 15368) => ({
  id,
  name,
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  started_at: new Date(Date.UTC(2026, 11, 23, 11, 0, id)).toISOString(),
  app: { id: app },
});
const runPages =
  (...pages) =>
  (data) =>
    (data[RUNS] = pages.map((check_runs) => ({
      total_count: pages.flat().length,
      check_runs,
    })));
const passing = ready[RUNS][0].check_runs;
/** The ready PR's runs plus `list`. */
const runs = (...list) => runPages([...passing, ...list]);
const without = (name) => passing.filter((run) => run.name !== name);
/** The run `name` comes from another app. */
const otherApp = (name) =>
  runPages([...without(name), check(1, "success", name, 9)]);
/** A full first page (100 runs) that holds everything in `list`. */
const fullPage = (list = passing) => [
  ...list,
  ...Array.from({ length: 100 - list.length }, (_, i) =>
    check(i + 200, "success", `job-${i}`),
  ),
];
const cancelled = check(2, "cancelled");
const cancelledRuns = {
  alone: runs(cancelled),
  afterPass: runs(check(3, "cancelled"), check(2, "success")),
  otherAppPassed: runs(check(3, "success", "lint", 9), cancelled),
  replaced: runs(check(3, "success"), cancelled),
};
/** `e2e` passed, but only on page 2. */
const e2eOnPage2 = runPages(fullPage(without("e2e")), [
  check(1, "success", "e2e"),
]);
const status = (state, context) => (data) =>
  (data[STATUS] = [{ state, total_count: 1, statuses: [{ context, state }] }]);
/** No `build` run, only a passing commit status with that name. */
const statusAsBuild = both(
  runPages(without("build")),
  status("success", "build"),
);
const ghError = (path) => (data) => delete data[path];

const autoMergeOn = pr({ auto_merge: { merge_method: "squash" } });
const mergeMethod = (method) => (data) =>
  (rules(data)[0].parameters.merge_method = method);
const CCR = `${PR}/ccr/auto_merge`;
const answer = (path, body) => (data) => (data[path] = [body]);
const failure = (stderr, stdout = "", status = 1) => ({
  $fail: { stderr, stdout, status },
});
/** A cloud session: GraphQL answers HTTP 403, `ccr/auto_merge` answers `put`. */
const refusal =
  "GitHub GraphQL is not available from Claude Code sessions; ...";
const cloud = (put = {}) =>
  both(
    answer(
      "graphql",
      failure(
        `gh: ${refusal} (HTTP 403)`,
        JSON.stringify({ message: refusal }),
      ),
    ),
    answer(CCR, put),
  );
/** GraphQL fails as given; a PUT would still be accepted. */
const graphqlFails = (stderr, stdout, status) =>
  both(cloud(), answer("graphql", failure(stderr, stdout, status)));
/** A GraphQL answer with `errors`; `gh` exits 1 on one unless `status` is 0. */
const graphqlError = (message, status) =>
  graphqlFails(
    `gh: ${message}`,
    JSON.stringify({ errors: [{ message }] }),
    status,
  );
const putFails = (message, code) =>
  cloud(failure(`gh: ${message} (HTTP ${code})`, JSON.stringify({ message })));
/** Read number `n` of the PR, and every later one, gets `later(first)`. */
const fromRead = (n, later) => (data) => {
  const first = data[PR][0];
  data[PR] = [{ $calls: [...Array(n - 1).fill(first), later(first)] }];
};
const headMoves = (n) =>
  fromRead(n, (first) => ({
    ...first,
    head: { ...first.head, sha: "a".repeat(sha.length) },
  }));
const readFails = (n) => fromRead(n, () => failure("gh: (HTTP 500)"));

const FILES = `${PR}/files`;
const DEPLOYS = "repos/o/r/actions/workflows/images.yml/runs";
const EVENTS = "repos/o/r/issues/7/events";
/** The PR changes these files (a name, or a whole entry), 100 to a page. */
const files =
  (...list) =>
  (data) => {
    const entries = list.map((f) =>
      typeof f === "string" ? { filename: f, status: "modified" } : f,
    );
    data[PR][0].changed_files = entries.length;
    data[FILES] = [];
    for (let i = 0; i < entries.length; i += 100)
      data[FILES].push(entries.slice(i, i + 100));
  };
const runUrl = (id) => `https://github.com/o/r/actions/runs/${id}`;
/** Finished `Images` push runs on master, newest first: 900, 899, … */
const deploys =
  (...conclusions) =>
  (data) => {
    const workflow_runs = conclusions.map((conclusion, i) => ({
      ...ready[DEPLOYS][0].workflow_runs[0],
      ...{ id: 900 - i, conclusion, html_url: runUrl(900 - i) },
    }));
    data[DEPLOYS] = [{ total_count: workflow_runs.length, workflow_runs }];
  };
/** The PR's events, oldest first, one array per page. */
const events =
  (...pages) =>
  (data) =>
    (data[EVENTS] = pages.map((page) => page.map((event) => ({ event }))));

module.exports = {
  ...{ FILES, DEPLOYS, EVENTS, files, deploys, events, runUrl },
  ...{ both, autoMergeOn, mergeMethod, CCR, cloud, graphqlFails, graphqlError },
  ...{ putFails, headMoves, readFails },
  ...{ ready, PR, RULES, RUNS, STATUS, sha, pr },
  ...{ otherBase, fromFork, fromDeletedFork, noQueue, approvalRequired },
  ...{
    check,
    runPages,
    runs,
    without,
    otherApp,
    fullPage,
    cancelledRuns,
    e2eOnPage2,
    status,
    statusAsBuild,
    ghError,
  },
};
