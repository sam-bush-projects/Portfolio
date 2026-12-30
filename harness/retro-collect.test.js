const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { repoRoot } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SCRIPT = path.join(repoRoot, "scripts", "retro-collect.mjs");
const REPO = "o/r";
const TOKEN = "fake-token-do-not-print";
const BODY = "PRIVATE-COMMIT-BODY-TEXT";

// A fake `gh`: serves fixture JSON by endpoint, pages arrays (and
// check_runs) 100 at a time, logs every argv, and fails on RETRO_FAIL.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.RETRO_GH_LOG, JSON.stringify(args) + "\\n");
const VALUED = new Set(["-X", "--method", "-H", "--header", "-q", "--jq"]);
const endpoint = args.find(
  (a, i) => i > 0 && !a.startsWith("-") && !VALUED.has(args[i - 1]),
);
const [route, query = ""] = endpoint.split("?");
if (route === process.env.RETRO_FAIL) {
  process.stderr.write("HTTP 502: Bad Gateway\\n");
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(process.env.RETRO_FIXTURE, "utf8"))[route];
if (data === undefined) {
  process.stderr.write("HTTP 404: Not Found (" + route + ")\\n");
  process.exit(1);
}
const params = new URLSearchParams(query);
const page = Number(params.get("page") || 1);
const size = Number(params.get("per_page") || 30);
const slice = (list) => list.slice((page - 1) * size, page * size);
const out = Array.isArray(data)
  ? slice(data)
  : { ...data, check_runs: slice(data.check_runs) };
process.stdout.write(JSON.stringify(out));
`;

const AGENT = (subject) =>
  `${subject}\n\n${BODY}\n\nClaude-Session: https://claude.ai/code/session_x`;
const HUMAN = (subject) => `${subject}\n\n${BODY}`;
// `parents` is the number of parents; without it the field is left out.
const commit = (sha, message, email, parents) => ({
  sha,
  commit: { message, ...(email ? { author: { email } } : {}) },
  ...(parents
    ? { parents: Array.from({ length: parents }, (_, i) => ({ sha: `p${i}` })) }
    : {}),
});
const run = (conclusion) => ({
  name: "check",
  status: "completed",
  conclusion,
});
const user = (login, type = "User") => ({ user: { login, type } });

function pr(number, title, { merged, updated, ref = `b${number}`, body }) {
  return {
    number,
    title,
    state: "closed",
    merged_at: merged ?? null,
    updated_at: updated,
    head: { ref },
    ...(body === undefined ? {} : { body }),
  };
}

const lines = (...list) => list.join("\n");
const reviewer = (text) => `- Reviewer (in session): ${text}`;

// PRs for retro-review-rounds: a label, the description and the rounds it
// states. One day per criterion, on days no other test's window covers.
const STATED = [
  [
    "a comment mark in inline code above",
    lines(
      "- Reads past a `<!--` mark in a description.",
      "",
      reviewer("pass, round 2 of 2"),
      "",
      "<!-- a later comment -->",
    ),
    2,
  ],
  [
    "a comment mark in double backticks above",
    lines("Reads past ``<!--`` too.", "", reviewer("pass, round 2 of 2")),
    2,
  ],
  ["pass, 3 rounds", reviewer("pass, 3 rounds"), 3],
  ["pass, 1 round", reviewer("pass, 1 round"), 1],
  ["a number before round", reviewer("pass, slice 1 round 2"), 2],
  ["a PR number before round", reviewer("pass, #344 round 2"), 2],
  ["a finding count", reviewer("pass, 3 round 1 findings fixed"), 1],
  [
    "two numbers after round",
    reviewer("no blocking findings in round 1 or round 2"),
    2,
  ],
  [
    "a count and an earlier round",
    reviewer("3 rounds, the finding from round 1 is fixed"),
    3,
  ],
  [
    "not run with a number",
    reviewer("not run: only Markdown, as in round 1"),
    0,
  ],
  ["not run later in the line", reviewer("pass, round 2 of 2; e2e not run"), 2],
  ["no bullet", "Reviewer (in session): pass, round 1 of 2", 1],
  [
    "CRLF line ends",
    ["## Commands run", "", reviewer("pass, round 2 of 2"), ""].join("\r\n"),
    2,
  ],
];
const template = fs.readFileSync(
  path.join(repoRoot, ".github", "pull_request_template.md"),
  "utf8",
);
const UNSTATED = [
  [
    "a sentence that mentions the line",
    "The collector now reads Reviewer (in session): pass, round 2 of 2.",
  ],
  ["a one-line comment", `<!-- ${reviewer("pass, round 2 of 2")} -->`],
  [
    "a multi-line comment",
    lines("<!--", reviewer("pass, round 2 of 2"), "-->"),
  ],
  [
    "a comment closed by --!>",
    lines("<!--", reviewer("pass, round 2 of 2"), "--!>", "Text after it."),
  ],
  ["the unfilled PR template", template],
  ["two digits before the singular", reviewer("pass, 21 round")],
  ["no reviewer line", "## Risks\n\nNone, after round 2."],
  ["no description", null],
];
const numbered = (from, cases) =>
  cases.map(([label, body, rounds = null], i) => ({
    number: from + i,
    label,
    body,
    rounds,
  }));
const AC1 = numbered(50, [...STATED, ...UNSTATED]);
const AC2 = numbered(75, [["bot comments", reviewer("pass, round 1 of 2"), 1]]);
const AC3 = numbered(80, [
  ["three", reviewer("pass, 3 rounds"), 3],
  ["two", reviewer("pass, round 2 of 2"), 2],
  ["none run", reviewer("not run: only Markdown"), 0],
  ["unknown", "No reviewer line here."],
]);
const ROUNDS_DAYS = [
  ["2026-12-24", AC1],
  ["2026-12-23", AC2],
  ["2026-12-22", AC3],
];

// Cells of a Markdown table row, split on unescaped pipes.
const cells = (row) =>
  row
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((c) => c.trim());

function fixture() {
  const fillers = Array.from({ length: 110 }, (_, i) =>
    pr(1000 + i, `Closed filler ${i}`, { updated: "2026-11-25T00:00:00Z" }),
  );
  // PRs for vertical-slices, one agent commit and a green run each.
  const slicePulls = [
    [35, "docs(specs): recording AC-9"],
    [34, "Records the AC-9 result"],
    [33, "feat: add a record page"],
    [32, "Record AC-5"],
    [31, "docs(specs): record AC-9"],
    [30, "size"],
  ];
  // PRs for retro-collect-accuracy, on a day no other test's window covers.
  const accuracyPulls = [
    [45, "Agent app merge"],
    [44, "Dependabot after an agent"],
    [43, "Failed, timed out and waiting runs"],
    [42, "Cancelled runs"],
    [41, "Hand fix titled Merge"],
    [40, "Update branch merge"],
  ];
  // Newest first, like the rest of the list.
  const roundsPulls = ROUNDS_DAYS.flatMap(([day, cases]) =>
    cases.map(({ number, label, body }) =>
      pr(number, label, {
        merged: `${day}T10:00:00Z`,
        updated: `${day}T10:00:00Z`,
        body,
      }),
    ),
  );
  const pulls = [
    ...roundsPulls,
    ...slicePulls.map(([number, title]) =>
      pr(number, title, {
        merged: "2026-12-20T10:00:00Z",
        updated: "2026-12-20T10:00:00Z",
      }),
    ),
    ...accuracyPulls.map(([number, title]) =>
      pr(number, title, {
        merged: "2026-12-18T10:00:00Z",
        updated: "2026-12-18T10:00:00Z",
      }),
    ),
    // December PRs for agent-commits, newest first: paging stops on a page
    // older than --since, so they must come before the older PRs.
    pr(24, "Only author-only agent commits", {
      merged: "2026-12-15T12:00:00Z",
      updated: "2026-12-15T12:00:00Z",
    }),
    pr(23, "Author-only agent then human", {
      merged: "2026-12-15T10:00:00Z",
      updated: "2026-12-15T10:00:00Z",
    }),
    pr(22, "Human author, no trailer", {
      merged: "2026-12-14T16:00:00Z",
      updated: "2026-12-14T16:00:00Z",
    }),
    pr(21, "Trailer and mixed-case author", {
      merged: "2026-12-14T14:00:00Z",
      updated: "2026-12-14T14:00:00Z",
    }),
    pr(20, "Author-only agent commit", {
      merged: "2026-12-14T10:00:00Z",
      updated: "2026-12-14T10:00:00Z",
    }),
    pr(7, "After the window", {
      merged: "2026-12-02T10:00:00Z",
      updated: "2026-12-02T10:00:00Z",
    }),
    ...fillers,
    pr(4, "Clean \\ change | ok", {
      merged: "2026-11-20T10:00:00Z",
      updated: "2026-11-20T10:00:00Z",
    }),
    pr(6, "Closed unmerged", { updated: "2026-11-18T10:00:00Z" }),
    pr(3, "Reviewed thrice", {
      merged: "2026-11-15T10:00:00Z",
      updated: "2026-11-15T10:00:00Z",
      body: reviewer("pass, 3 rounds"),
    }),
    pr(2, "Same branch name", {
      merged: "2026-11-12T10:00:00Z",
      updated: "2026-11-12T10:00:00Z",
      ref: "feature",
    }),
    pr(1, "Agent feature fixed by hand", {
      merged: "2026-11-10T10:00:00Z",
      updated: "2026-11-10T10:00:00Z",
      ref: "feature",
    }),
    pr(5, "Before the window", {
      merged: "2026-10-20T10:00:00Z",
      updated: "2026-10-21T10:00:00Z",
    }),
  ];
  const f = { [`repos/${REPO}/pulls`]: pulls };
  const commits = {
    1: [commit("c1", AGENT("feat: a")), commit("c2", HUMAN("fix: by hand"))],
    2: [commit("c3", AGENT("feat: b"))],
    3: [commit("c4", AGENT("feat: c"))],
    4: [
      commit(
        "c5",
        "feat: d\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>",
      ),
    ],
    20: [commit("d1", HUMAN("feat: e"), "noreply@anthropic.com")],
    21: [
      commit(
        "d2",
        "feat: f\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>",
        "sam@example.com",
      ),
      commit("d3", HUMAN("feat: g"), "NoReply@Anthropic.com"),
    ],
    22: [commit("d4", HUMAN("fix: h"), "sam@example.com")],
    23: [
      commit("d5", HUMAN("feat: i"), "noreply@anthropic.com"),
      commit("d6", HUMAN("fix: j"), "sam@example.com"),
    ],
    24: [
      commit("d7", HUMAN("feat: k"), "noreply@anthropic.com"),
      commit("d8", HUMAN("feat: l"), "noreply@anthropic.com"),
    ],
  };
  const runs = {
    c1: [run("success"), run("failure")],
    c2: [run("success")],
    c3: [run("failure"), run("timed_out")],
    c4: [run("success")],
    c5: [run("success")],
    ...Object.fromEntries(
      ["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8"].map((sha) => [
        sha,
        [run("success")],
      ]),
    ),
  };
  const issueComments = {
    3: [
      user("github-actions[bot]", "Bot"),
      user("github-actions[bot]", "Bot"),
      user("github-actions[bot]", "Bot"),
      user("dependabot[bot]", "Bot"),
      user("sbush92"),
    ],
  };
  const reviewComments = {
    3: [user("copilot-pull-request-reviewer[bot]", "Bot"), user("sbush92")],
  };
  for (const [n] of slicePulls) {
    commits[n] = [commit(`e${n}`, AGENT("feat: m"))];
    runs[`e${n}`] = [run("success")];
  }
  for (const [, cases] of ROUNDS_DAYS) {
    for (const { number } of cases) {
      commits[number] = [commit(`r${number}`, AGENT("feat: t"))];
      runs[`r${number}`] = [run("success")];
    }
  }
  for (const { number } of AC2) {
    issueComments[number] = Array.from({ length: 3 }, () =>
      user("github-actions[bot]", "Bot"),
    );
  }
  const human = "sam@example.com";
  const dependabot = "49699333+dependabot[bot]@users.noreply.github.com";
  Object.assign(commits, {
    40: [
      commit("m1", AGENT("feat: n")),
      commit("m2", HUMAN("Merge branch 'master' into b40"), human, 2),
    ],
    41: [
      commit("m3", AGENT("feat: o")),
      commit("m4", HUMAN("Merge duplicate rows"), human, 1),
    ],
    42: [commit("m5", AGENT("feat: p"))],
    43: [commit("m6", AGENT("feat: q"))],
    44: [
      commit("m7", AGENT("feat: r")),
      commit("m8", HUMAN("chore(deps): bump a"), dependabot),
      commit(
        "m9",
        HUMAN("chore(deps): bump b"),
        "49699333+Dependabot[BOT]@Users.NoReply.GitHub.com",
      ),
    ],
    45: [
      commit("m10", AGENT("feat: s")),
      commit(
        "m11",
        HUMAN("Merge branch 'master' into b45"),
        "209825114+claude[bot]@users.noreply.github.com",
        2,
      ),
    ],
  });
  for (const [n] of accuracyPulls) {
    for (const { sha } of commits[n]) runs[sha] = [run("success")];
  }
  runs.m5 = [run("success"), run("cancelled"), run("cancelled")];
  runs.m6 = [run("failure"), run("timed_out"), run("action_required")];
  const file = (filename, additions, deletions) => ({
    filename,
    additions,
    deletions,
  });
  // PR 30: 30 core lines, split so both pages of the file list are needed.
  const files = {
    30: [
      file("backend/createApp.js", 12, 8),
      ...Array.from({ length: 100 }, (_, i) =>
        file(`frontend/src/moved-${i}.ts`, 0, 0),
      ),
      file("frontend/src/App.tsx", 7, 3),
      file("package-lock.json", 1200, 800),
      file("test-support/fixtures/blog-posts.json", 60, 40),
    ],
  };
  const numbers = [
    1,
    2,
    3,
    4,
    20,
    21,
    22,
    23,
    24,
    ...slicePulls.map(([n]) => n),
    ...accuracyPulls.map(([n]) => n),
    ...ROUNDS_DAYS.flatMap(([, cases]) => cases.map((c) => c.number)),
  ];
  for (const n of numbers) {
    f[`repos/${REPO}/pulls/${n}/files`] = files[n] ?? [];
    f[`repos/${REPO}/pulls/${n}/commits`] = commits[n];
    f[`repos/${REPO}/issues/${n}/comments`] = issueComments[n] ?? [];
    f[`repos/${REPO}/pulls/${n}/comments`] = reviewComments[n] ?? [];
  }
  for (const [sha, list] of Object.entries(runs)) {
    f[`repos/${REPO}/commits/${sha}/check-runs`] = {
      total_count: list.length,
      check_runs: list,
    };
  }
  return f;
}

let tmp;
let env;
let log;

function collect(args, { viaNpm = false, extraEnv = {} } = {}) {
  fs.writeFileSync(log, "");
  const r = viaNpm
    ? spawnSync(
        path.join(path.dirname(process.execPath), "npm"),
        ["run", "--silent", "retro:collect", "--", ...args],
        { cwd: repoRoot, encoding: "utf8", env: { ...env, ...extraEnv } },
      )
    : spawnSync(process.execPath, [SCRIPT, ...args], {
        cwd: repoRoot,
        encoding: "utf8",
        env: { ...env, ...extraEnv },
      });
  const calls = fs
    .readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  return { ...r, calls };
}

const WINDOW = [
  "--since",
  "2026-11-01",
  "--until",
  "2026-11-30",
  "--repo",
  REPO,
];
const json = () => JSON.parse(collect([...WINDOW, "--json"]).stdout);
const prOf = (data, n) => data.prs.find((p) => p.number === n);

function assertReadOnly(calls) {
  const WRITE_FLAGS = new Set([
    "-f",
    "-F",
    "--field",
    "--raw-field",
    "--input",
  ]);
  for (const args of calls) {
    assert.equal(args[0], "api", JSON.stringify(args));
    args.forEach((arg, i) => {
      assert.ok(!WRITE_FLAGS.has(arg), `write flag in ${JSON.stringify(args)}`);
      if (arg === "-X" || arg === "--method") {
        assert.equal(args[i + 1], "GET", JSON.stringify(args));
      }
      assert.doesNotMatch(arg, /^--method=(?!GET$)/);
    });
  }
}

describe("learning-loop", () => {
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "retro-collect-"));
    const bin = path.join(tmp, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
    const fixtureFile = path.join(tmp, "fixture.json");
    fs.writeFileSync(fixtureFile, JSON.stringify(fixture()));
    log = path.join(tmp, "calls.log");
    env = {
      ...cleanEnv(),
      PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`,
      GH_TOKEN: TOKEN,
      RETRO_FIXTURE: fixtureFile,
      RETRO_GH_LOG: log,
    };
  });

  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  describe("collector arguments", () => {
    const BAD = [
      ["no --since", ["--repo", REPO]],
      ["a bad date", ["--since", "2026-13-40", "--repo", REPO]],
      ["a day that rolls over", ["--since", "2026-02-30", "--repo", REPO]],
      ["not a date", ["--since", "last month", "--repo", REPO]],
      [
        "--until before --since",
        ["--since", "2026-11-10", "--until", "2026-11-01"],
      ],
      ["an unknown flag", ["--since", "2026-11-01", "--weekly"]],
    ];
    for (const [label, args] of BAD) {
      it(`AC-1: ${label} exits 2 with usage, through npm run`, () => {
        const r = collect(args, { viaNpm: true });
        assert.equal(r.status, 2, r.stderr);
        assert.match(
          r.stderr,
          /usage: npm run retro:collect -- --since YYYY-MM-DD/i,
        );
        assert.equal(r.stdout, "");
        assert.equal(r.calls.length, 0, "no gh call on bad arguments");
      });
    }
  });

  it("AC-2: a failing gh call exits 1, names the endpoint and prints no report", () => {
    const failing = `repos/${REPO}/pulls/3/commits`;
    for (const viaNpm of [false, true]) {
      const r = collect(WINDOW, { viaNpm, extraEnv: { RETRO_FAIL: failing } });
      assert.equal(r.status, 1, r.stderr);
      assert.ok(r.stderr.includes(failing), r.stderr);
      assert.equal(r.stdout, "");
    }
  });

  it("AC-3: only PRs merged inside the window, across pages, with agent and human commits", () => {
    const data = json();
    assert.deepEqual(data.prs.map((p) => p.number).sort(), [1, 2, 3, 4]);
    assert.deepEqual(
      [prOf(data, 1).agent_commits, prOf(data, 1).human_commits],
      [1, 1],
    );
    assert.deepEqual(
      [prOf(data, 4).agent_commits, prOf(data, 4).human_commits],
      [1, 0],
      "Co-Authored-By: Claude marks an agent commit",
    );
    assert.equal(data.totals.prs, 4);
    assert.equal(data.totals.agent_commits, 4);
    assert.equal(data.totals.human_commits, 1);
  });

  it("AC-4: CI is counted per PR commit, never per branch name", () => {
    const data = json();
    const one = prOf(data, 1);
    assert.deepEqual([one.ci_commits, one.ci_runs, one.red_runs], [2, 3, 1]);
    const two = prOf(data, 2);
    assert.deepEqual([two.ci_commits, two.ci_runs, two.red_runs], [1, 2, 2]);
    assert.equal(data.totals.ci_runs, 7);
    assert.equal(data.totals.red_runs, 3);
  });

  it("AC-5: bot comments are Bot accounts only; review rounds come from the description", () => {
    const three = prOf(json(), 3);
    assert.equal(three.review_rounds, 3);
    assert.equal(three.bot_comments, 5);
    const one = prOf(json(), 1);
    assert.deepEqual([one.review_rounds, one.bot_comments], [null, 0]);
  });

  it("AC-6: PRs that need a look are flagged with their reason", () => {
    const data = json();
    assert.match(
      prOf(data, 1).needs_look.join("; "),
      /human commit after an agent commit/,
    );
    assert.match(prOf(data, 2).needs_look.join("; "), /2 red CI runs/);
    assert.match(prOf(data, 3).needs_look.join("; "), /3 review rounds/);
    assert.deepEqual(prOf(data, 4).needs_look, []);
    assert.equal(data.totals.needs_look, 3);

    const md = collect(WINDOW).stdout;
    const list = md.slice(md.indexOf("## Needs a look"));
    for (const n of [1, 2, 3]) assert.match(list, new RegExp(`#${n}\\b`));
    assert.doesNotMatch(list, /#4\b/);
  });

  it("AC-7: JSON and markdown outputs, an empty window, and nothing private printed", () => {
    const data = json();
    for (const key of ["window", "repo", "totals", "prs"]) {
      assert.ok(key in data, `JSON has no ${key}`);
    }
    assert.deepEqual(data.window, { since: "2026-11-01", until: "2026-11-30" });
    assert.equal(data.repo, REPO);

    const r = collect(WINDOW);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^\*\*Totals:\*\* 4 PRs/m);
    assert.match(r.stdout, /^\| PR \| Title \|/m);
    assert.match(r.stdout, /^\| #1 \| Agent feature fixed by hand \|/m);
    assert.match(r.stdout, /^## Needs a look$/m);
    // Backslashes are escaped before pipes, so a title can't break its row.
    assert.ok(
      r.stdout.includes("| #4 | Clean \\\\ change \\| ok |"),
      "PR titles must escape backslashes and pipes",
    );

    const empty = collect([
      "--since",
      "2025-01-01",
      "--until",
      "2025-01-31",
      "--repo",
      REPO,
    ]);
    assert.equal(empty.status, 0, empty.stderr);
    assert.match(empty.stdout, /No merged PRs/);

    for (const out of [r.stdout + r.stderr, JSON.stringify(data)]) {
      assert.ok(!out.includes(TOKEN), "the token was printed");
      assert.ok(!out.includes(BODY), "a commit body was printed");
    }
  });

  it("AC-8: every gh call is a read-only GET through gh api", () => {
    const r = collect(WINDOW);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.calls.length > 10, "the collector made too few calls");
    assertReadOnly(r.calls);
    assert.ok(
      r.calls.some((a) => a.some((x) => /pulls\?.*page=2/.test(x))),
      "the PR list must be paged",
    );
  });

  describe("vertical-slices", () => {
    const DAY = [
      "--since",
      "2026-12-20",
      "--until",
      "2026-12-20",
      "--repo",
      REPO,
    ];
    const report = (flags = []) => {
      const r = collect([...DAY, ...flags]);
      assert.equal(r.status, 0, r.stderr);
      return r;
    };
    const day = () => JSON.parse(report(["--json"]).stdout);
    it("AC-13: core lines count source changes, not lockfiles or shared fixtures, with read-only calls", () => {
      const md = report();
      const rows = md.stdout.split("\n").filter((l) => l.startsWith("|"));
      const column = cells(rows[0]).indexOf("Core lines");
      assert.notEqual(column, -1, `no Core lines column in ${rows[0]}`);
      const row = rows.find((l) => l.startsWith("| #30 |"));
      assert.equal(cells(row)[column], "30");
      assertReadOnly(md.calls);

      const r = report(["--json"]);
      assert.equal(prOf(JSON.parse(r.stdout), 30).core_lines, 30);
      assertReadOnly(r.calls);
    });

    it("AC-14: a PR titled Record is flagged as a follow-up; record elsewhere in a title is not", () => {
      const data = day();
      for (const n of [31, 32]) {
        assert.deepEqual(prOf(data, n).needs_look, ["follow-up PR"], `#${n}`);
      }
      // 33 has record mid-title; 34 and 35 only start with a longer word.
      for (const n of [33, 34, 35]) {
        assert.deepEqual(prOf(data, n).needs_look, [], `#${n}`);
      }

      const md = report().stdout;
      const list = md.slice(md.indexOf("## Needs a look"));
      for (const n of [31, 32]) {
        assert.match(list, new RegExp(`^- #${n} .*follow-up PR`, "m"));
      }
      for (const n of [33, 34, 35]) {
        assert.doesNotMatch(list, new RegExp(`#${n}\\b`));
      }
    });
  });

  describe("agent-commits", () => {
    const DEC = [
      "--since",
      "2026-12-14",
      "--until",
      "2026-12-15",
      "--repo",
      REPO,
      "--json",
    ];
    const december = () => {
      const r = collect(DEC);
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    };
    const counts = (p) => [p.agent_commits, p.human_commits];
    const flagged = (p) =>
      p.needs_look.some((x) => /human commit after an agent commit/.test(x));

    it("AC-1: a commit authored noreply@anthropic.com with no trailer counts as an agent commit", () => {
      const data = december();
      assert.deepEqual(
        data.prs.map((p) => p.number).sort(),
        [20, 21, 22, 23, 24],
      );
      assert.deepEqual(counts(prOf(data, 20)), [1, 0]);
    });

    it("AC-2: a trailer, or the author email in any case, marks an agent commit; a human email does not", () => {
      const data = december();
      assert.deepEqual(
        counts(prOf(data, 21)),
        [2, 0],
        "trailer with a human email, and NoReply@Anthropic.com",
      );
      assert.deepEqual(counts(prOf(data, 22)), [0, 1]);
    });

    it("AC-3: a human commit after an author-only agent commit is flagged; author-only agent commits alone are not", () => {
      const data = december();
      assert.deepEqual(counts(prOf(data, 23)), [1, 1]);
      assert.ok(flagged(prOf(data, 23)), "PR 23 should be flagged");
      assert.deepEqual(counts(prOf(data, 24)), [2, 0]);
      assert.ok(!flagged(prOf(data, 24)), "PR 24 should not be flagged");
    });
  });

  describe("retro-collect-accuracy", () => {
    const DAY = [
      "--since",
      "2026-12-18",
      "--until",
      "2026-12-18",
      "--repo",
      REPO,
      "--json",
    ];
    const day = (n) => {
      const r = collect(DAY);
      assert.equal(r.status, 0, r.stderr);
      return prOf(JSON.parse(r.stdout), n);
    };
    const counts = (p) => [p.agent_commits, p.human_commits];
    const ci = (p) => [p.ci_runs, p.red_runs];

    it("AC-1: a two-parent human commit counts in neither column; its CI runs still count", () => {
      const p = day(40);
      assert.deepEqual(counts(p), [1, 0]);
      assert.deepEqual(p.needs_look, []);
      assert.deepEqual([p.ci_commits, p.ci_runs], [2, 2]);
    });

    it("AC-1: a one-parent human commit titled Merge duplicate rows is counted and flagged", () => {
      const p = day(41);
      assert.deepEqual(counts(p), [1, 1]);
      assert.deepEqual(p.needs_look, ["human commit after an agent commit"]);
    });

    it("AC-2: cancelled runs count under CI runs but are not red", () => {
      const p = day(42);
      assert.deepEqual(ci(p), [3, 0]);
      assert.deepEqual(p.needs_look, []);
    });

    it("AC-2: failure, timed_out and action_required runs are red and flagged", () => {
      const p = day(43);
      assert.deepEqual(ci(p), [3, 3]);
      assert.deepEqual(p.needs_look, ["3 red CI runs"]);
    });

    it("AC-3: Dependabot commits count in neither column, in any letter case", () => {
      const p = day(44);
      assert.deepEqual(counts(p), [1, 0]);
      assert.deepEqual(p.needs_look, []);
    });

    it("AC-4: a two-parent claude[bot] commit counts as an agent commit", () => {
      assert.deepEqual(counts(day(45)), [2, 0]);
    });
  });

  describe("retro-review-rounds", () => {
    const report = (day, flags = []) => {
      const args = ["--since", day, "--until", day, "--repo", REPO];
      const r = collect([...args, ...flags]);
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    };
    const both = (day) => ({
      md: report(day),
      data: JSON.parse(report(day, ["--json"])),
    });
    // The "Review rounds" cell of each PR's table row, found by its header.
    const column = (md, cases) => {
      const rows = md.split("\n").filter((l) => l.startsWith("|"));
      const index = cells(rows[0]).indexOf("Review rounds");
      assert.notEqual(index, -1, `no Review rounds column in ${rows[0]}`);
      return Object.fromEntries(
        cases.map(({ number, label }) => {
          const row = rows.find((l) => l.startsWith(`| #${number} |`));
          return [label, row && cells(row)[index]];
        }),
      );
    };
    // Checks the table and the JSON for every case, all at once.
    const assertRounds = ({ md, data }, cases) => {
      const byLabel = (value) =>
        Object.fromEntries(cases.map((c) => [c.label, value(c)]));
      assert.deepEqual(
        byLabel((c) => prOf(data, c.number).review_rounds),
        byLabel((c) => c.rounds),
      );
      assert.deepEqual(
        column(md, cases),
        byLabel((c) => String(c.rounds ?? "?")),
      );
    };
    const known = AC1.filter((c) => c.rounds !== null);
    const unknown = AC1.filter((c) => c.rounds === null);

    it("AC-1: the reviewer line of the description gives the rounds", () => {
      assertRounds(both("2026-12-24"), known);
    });

    it("AC-1: without a shown, readable reviewer line the rounds are unknown", () => {
      const out = both("2026-12-24");
      assertRounds(out, unknown);
      assert.ok(
        out.md.includes(
          ` 23 review rounds (${unknown.length} PRs state none),`,
        ),
        out.md,
      );
      assert.equal(out.data.totals.review_rounds, 23);
      assert.equal(out.data.totals.review_rounds_unknown, unknown.length);
    });

    it("AC-2: github-actions[bot] comments are bot comments, not review rounds", () => {
      const { md, data } = both("2026-12-23");
      const p = prOf(data, AC2[0].number);
      assert.deepEqual([p.review_rounds, p.bot_comments], [1, 3]);
      assert.ok(md.includes(" 1 review rounds, 3 bot comments,"), md);
      assert.equal(data.totals.review_rounds_unknown, 0);
    });

    it("AC-3: only more than 2 stated rounds are flagged, and unknown PRs are totalled apart", () => {
      const { md, data } = both("2026-12-22");
      assert.deepEqual(
        AC3.map((c) => prOf(data, c.number).needs_look),
        [["3 review rounds"], [], [], []],
      );
      assert.ok(md.includes(" 5 review rounds (1 PR states none),"), md);
      assert.equal(data.totals.review_rounds, 5);
      assert.equal(data.totals.review_rounds_unknown, 1);
    });
  });
});
