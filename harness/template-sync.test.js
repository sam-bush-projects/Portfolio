const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  exists,
  repoRoot,
  readText,
  readYaml,
  readLimit,
  section,
  setupNodeSteps,
  table,
} = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

// The fake gh is shared with setup-check.test.js, hence its variable names.
const gh = path.join(repoRoot, "test-support/fixtures/setup-check/gh.js");
const script = path.join(repoRoot, "scripts/template-sync.mjs");
const UP = "sam-bush-projects/ai-bootstrap";
const TEMPLATE = `repos/${UP}`;
const PULLS = `${TEMPLATE}/pulls`;
const ISSUES = "repos/o/r/issues";
const LABEL = "repos/o/r/labels/template-sync";
const WORKFLOW = ".github/workflows/template-sync.yml";
const CURRENT = `template-sync: up to date with ${UP}\n`;
const LEDGER = `Upstream: ${UP}
Since: 2026-12-13

| Template PR | Status  | Port | Notes    |
| ----------- | ------- | ---- | -------- |
| #38         | adapted | #191 |          |
| #40         | skipped |      | not here |
`;

const pr = (number, merged = "2026-12-20", updated = "2026-12-21") => ({
  number,
  title: `Change ${number}`,
  state: "closed",
  merged_at: merged && `${merged}T12:00:00Z`,
  updated_at: `${updated}T12:00:00Z`,
  html_url: `https://github.com/${UP}/pull/${number}`,
});
const line = (n, date = "2026-12-20") =>
  `- #${n} Change ${n} (merged ${date}): https://github.com/${UP}/pull/${n}\n`;
const issue = (end) => ({ title: `Template sync: x (${UP}#${end}` });
// 100 PRs merged before Since, filling the first page.
const filler = (updated) =>
  Array.from({ length: 100 }, (_, i) => pr(1000 + i, "2026-12-01", updated));

let dir;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "template-sync-"));
  fs.mkdirSync(path.join(dir, "docs"));
  const stub = `#!/bin/sh\nexec '${process.execPath}' '${gh}' "$@"\n`;
  fs.writeFileSync(path.join(dir, "gh"), stub, { mode: 0o755 });
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const ledger = (text) =>
  fs.writeFileSync(path.join(dir, "docs/template-sync.md"), text);
beforeEach(() => ledger(LEDGER));

function run({ pulls = [], issues = [], data, args = [], env = {} } = {}) {
  const [json, log] = ["data.json", "log"].map((name) => path.join(dir, name));
  const answers = {
    [TEMPLATE]: { default_branch: "trunk" },
    [PULLS]: pulls,
    [ISSUES]: issues,
    [LABEL]: { name: "template-sync" },
    [`POST ${ISSUES}`]: {
      number: 900,
      html_url: "https://github.com/o/r/issues/900",
    },
    ...data,
  };
  fs.writeFileSync(json, JSON.stringify(answers));
  fs.writeFileSync(log, "");
  const full = {
    ...cleanEnv(),
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GITHUB_REPOSITORY: "o/r",
    SETUP_CHECK_FIXTURE: json,
    SETUP_CHECK_LOG: log,
    ...env,
  };
  const options = { cwd: dir, env: full, encoding: "utf8" };
  const result = spawnSync(process.execPath, [script, ...args], options);
  const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { ...result, calls: calls.map((c) => JSON.parse(c)) };
}

function assertPrints(r, stdout) {
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, stdout);
}

function assertError(r, ...named) {
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /^template-sync: .+\n$/);
  for (const text of named)
    assert.ok(r.stderr.includes(text), `${r.stderr} lacks ${text}`);
}

const to = (r, p) => r.calls.filter((c) => c[1].split("?")[0] === p);

const filesOf = (n) => `${PULLS}/${n}/files`;
const files = (n, ...names) => ({
  [filesOf(n)]: names.map((filename) => ({ filename })),
});
const isPost = (call) => call.includes("-f") || call.includes("POST");
// The fields of each issue created, from `-f key=value` pairs.
function created(r) {
  return r.calls.filter(isPost).map((call) => {
    assert.equal(call[1], ISSUES, call.join(" "));
    assert.ok(!call.includes("-F"), "-F reads files and types; use -f");
    const pairs = call.flatMap((arg, i) => {
      if (call[i - 1] !== "-f") return [];
      const at = arg.indexOf("=");
      return [[arg.slice(0, at), arg.slice(at + 1)]];
    });
    return Object.fromEntries(pairs);
  });
}
const titleOf = (n, title = `Change ${n}`) =>
  `Template sync: ${title} (${UP}#${n})`;
const open = (options) => run({ args: ["--open"], ...options });

describe("template-sync", () => {
  it("AC-1: prints only the merged PR with no row, and writes nothing", () => {
    const pulls = [pr(37, "2026-12-12"), pr(38), pr(39, null), pr(40), pr(41)];
    const r = run({ pulls });
    assertPrints(r, line(41));
    for (const call of r.calls)
      assert.deepEqual([call.length, call[0]], [2, "api"], call.join(" "));
    const query = (p) => new URLSearchParams(to(r, p)[0][1].split("?")[1]);
    const expected = {
      [PULLS]: "state=closed&base=trunk&sort=updated&direction=desc",
      [ISSUES]: "labels=template-sync&state=all",
    };
    for (const [p, wanted] of Object.entries(expected))
      for (const [key, value] of new URLSearchParams(wanted))
        assert.equal(query(p).get(key), value, `${p} ${key}`);
  });

  it("AC-1: finds a PR on the second page", () => {
    assertPrints(run({ pulls: [...filler(), pr(41)] }), line(41));
  });

  it("AC-1: stops after a page last updated before Since", () => {
    const r = run({ pulls: [...filler("2026-12-01"), pr(41)] });
    assertPrints(r, CURRENT);
    assert.equal(to(r, PULLS).length, 1);
  });

  it("AC-1: drops PRs with an issue and prints the rest oldest first", () => {
    const pulls = [
      pr(45),
      pr(44, "2026-12-19"),
      pr(43, "2026-12-18"),
      pr(42, "2026-12-13"),
    ];
    const others = Array.from({ length: 100 }, () => ({ title: "other" }));
    const issues = [issue("43) more text"), issue("442)"), ...others];
    const r = run({ pulls, issues: [...issues, issue("45)")] });
    const wanted = [line(42, "2026-12-13"), line(43, "2026-12-18")];
    assertPrints(r, wanted.join("") + line(44, "2026-12-19"));
  });

  it("AC-1: reads the repository from --repo or origin", () => {
    const pulls = [pr(41)];
    const flag = run({
      pulls,
      args: ["--repo", "from/flag"],
      data: { "repos/from/flag/issues": [] },
    });
    assertPrints(flag, line(41));
    assert.equal(to(flag, "repos/from/flag/issues").length, 1);
    const git = (...args) =>
      spawnSync("git", args, { cwd: dir, env: cleanEnv() });
    git("init", "-q");
    git("remote", "add", "origin", "https://github.com/from/origin.git");
    const origin = run({
      pulls,
      env: { GITHUB_REPOSITORY: undefined },
      data: { "repos/from/origin/issues": [] },
    });
    assertPrints(origin, line(41));
    assert.equal(to(origin, "repos/from/origin/issues").length, 1);
  });

  it("AC-3: a missing ledger is one error line naming the path, with no gh call", () => {
    fs.rmSync(path.join(dir, "docs/template-sync.md"));
    for (const [args, named] of [
      [[], "docs/template-sync.md"],
      [["--ledger", "docs/absent.md"], "docs/absent.md"],
    ]) {
      const r = run({ args });
      assertError(r, named);
      assert.deepEqual(r.calls, []);
    }
  });

  const edit = (from, into) => () => ledger(LEDGER.replace(from, into));
  const forbidden = (p) => ({ data: { [p]: { http: 403 } } });
  for (const [name, named, setup, options] of [
    ["there is no Upstream line", ["Upstream"], edit(/^Upstream.*\n/, "")],
    ["Since is not a date", ["Since"], edit("2026-12-13", "soon")],
    ["Since is not a real date", ["Since"], edit("2026-12-13", "2026-02-30")],
    ["a status is unknown", ["#38", "merged"], edit("adapted", "merged")],
    ["a flag is unknown", ["--nope"], null, { args: ["--nope"] }],
    ["--repo has no value", ["--repo"], null, { args: ["--repo"] }],
    ["reading the template fails", [TEMPLATE], null, forbidden(TEMPLATE)],
    ["listing its PRs fails", [PULLS], null, forbidden(PULLS)],
    ["listing the issues fails", [ISSUES], null, forbidden(ISSUES)],
  ])
    it(`AC-4: exits 1 with one line when ${name}`, () => {
      setup?.();
      assertError(run({ pulls: [pr(41)], ...options }), ...named);
    });

  it("AC-2: opens one issue for each PR, oldest first, after every read", () => {
    const r = open({
      pulls: [pr(43), pr(41, "2026-12-18")],
      data: {
        ...files(41, "AGENTS.md", "scripts/a.mjs"),
        ...files(43, "docs/b.md"),
      },
    });
    assertPrints(r, line(41, "2026-12-18") + line(43));
    const issues = created(r);
    assert.deepEqual(
      issues.map((i) => [i.title, i["labels[]"]]),
      [
        [titleOf(41), "template-sync"],
        [titleOf(43), "template-sync"],
      ],
    );
    for (const [i, n, date, names] of [
      [0, 41, "2026-12-18", ["AGENTS.md", "scripts/a.mjs"]],
      [1, 43, "2026-12-20", ["docs/b.md"]],
    ]) {
      const { body } = issues[i];
      for (const part of [`https://github.com/${UP}/pull/${n}`, date, ...names])
        assert.ok(body.includes(part), `#${n} body lacks ${part}:\n${body}`);
      assert.ok(
        body.trimEnd().endsWith("\nPort it with the port-template skill."),
        body,
      );
    }
    assert.ok(!issues[0].body.includes("docs/b.md"), issues[0].body);
    const first = r.calls.findIndex(isPost);
    for (const read of [LABEL, filesOf(41), filesOf(43)]) {
      const at = r.calls.findIndex((c) => c[1].split("?")[0] === read);
      assert.ok(at >= 0 && at < first, `${read} is not read before the POST`);
    }
  });

  it("AC-2: passes a title with shell characters through unchanged", () => {
    const title = `Run $(touch pwned) "now"; it's \`done\``;
    const r = open({
      pulls: [{ ...pr(41), title }],
      data: files(41, "a.md"),
    });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(
      created(r).map((i) => i.title),
      [titleOf(41, title)],
    );
    assert.ok(!fs.existsSync(path.join(dir, "pwned")), "a shell ran the title");
  });

  it("AC-2: lists all of more than 100 changed files", () => {
    const names = Array.from({ length: 101 }, (_, i) => `src/file-${i}.js`);
    const r = open({ pulls: [pr(41)], data: files(41, ...names) });
    assertPrints(r, line(41));
    assert.equal(to(r, filesOf(41)).length, 2);
    const [{ body }] = created(r);
    const words = new Set(body.match(/src\/file-\d+\.js/g));
    assert.deepEqual([...words], names);
  });

  it("AC-2: creates no issue for a PR whose issue is closed", () => {
    const r = open({
      pulls: [pr(41), pr(43)],
      issues: [{ title: titleOf(41), state: "closed" }],
      data: files(43, "a.md"),
    });
    assertPrints(r, line(43));
    assert.deepEqual(
      created(r).map((i) => i.title),
      [titleOf(43)],
    );
  });

  it("AC-2: creates nothing when up to date", () => {
    const r = open({ pulls: [pr(38)] });
    assertPrints(r, CURRENT);
    assert.deepEqual(created(r), []);
  });

  it("AC-2: creates one issue for a PR listed on two pages", () => {
    const pulls = [pr(41), ...filler().slice(0, 99), pr(41)];
    const r = open({ pulls, data: files(41, "a.md") });
    assertPrints(r, line(41));
    assert.equal(created(r).length, 1);
  });

  it("AC-2: does not take a pull request here for the issue", () => {
    const r = open({
      pulls: [pr(41)],
      issues: [{ title: titleOf(41), pull_request: {} }],
      data: files(41, "a.md"),
    });
    assertPrints(r, line(41));
    assert.equal(created(r).length, 1);
  });

  it("AC-4: exits 1 with one line when creating an issue fails", () => {
    const r = open({
      pulls: [pr(41), pr(43)],
      data: {
        ...files(41, "a.md"),
        ...files(43, "b.md"),
        [`POST ${ISSUES}`]: { http: 500 },
      },
    });
    assertError(r, ISSUES);
    assert.equal(created(r).length, 1);
  });

  for (const [when, pulls] of [
    ["PRs are left", [pr(41)]],
    ["nothing is left", []],
  ])
    it(`AC-10: a missing label stops before any issue when ${when}`, () => {
      const r = open({
        pulls,
        data: { ...files(41, "a.md"), [LABEL]: undefined },
      });
      assertError(r, "gh label create template-sync");
      assert.deepEqual(created(r), []);
    });

  it("AC-10: a label read that is refused names the call, not the label", () => {
    const r = open({
      pulls: [pr(41)],
      data: { ...files(41, "a.md"), [LABEL]: { http: 403 } },
    });
    assertError(r, LABEL);
    assert.ok(!r.stderr.includes("gh label create"), r.stderr);
    assert.deepEqual(created(r), []);
  });

  it("AC-10: a failed files read names the call and creates no issue", () => {
    const r = open({
      pulls: [pr(41, "2026-12-18"), pr(43)],
      data: { ...files(41, "a.md"), [filesOf(43)]: { http: 403 } },
    });
    assertError(r, "pulls/43/files");
    assert.deepEqual(created(r), []);
  });

  it("AC-5: the workflow runs --open daily, with only GITHUB_TOKEN", () => {
    assert.ok(exists(WORKFLOW), `${WORKFLOW} is missing`);
    const text = readText(WORKFLOW);
    const workflow = readYaml(WORKFLOW);
    assert.deepEqual(Object.keys(workflow.on).sort(), [
      "schedule",
      "workflow_dispatch",
    ]);
    assert.deepEqual(workflow.on.schedule, [{ cron: "17 14 * * *" }]);
    const jobs = Object.values(workflow.jobs);
    assert.equal(jobs.length, 1);
    const [job] = jobs;
    const allowed = { contents: "read", issues: "write" };
    for (const granted of [workflow.permissions, job.permissions])
      if (granted !== undefined) assert.deepEqual(granted, allowed);
    assert.deepEqual(job.permissions ?? workflow.permissions, allowed);
    assert.deepEqual(
      [...new Set(text.match(/(?<=\bsecrets\.)\w+/g))],
      ["GITHUB_TOKEN"],
    );
    assert.doesNotMatch(text, /secrets:\s*inherit|secrets\[/);
    assert.equal(job["timeout-minutes"], 10);
    assert.deepEqual(workflow.concurrency ?? job.concurrency, {
      group: "template-sync",
      "cancel-in-progress": false,
    });
    const setup = setupNodeSteps(workflow);
    assert.equal(setup.length, 1);
    assert.equal(setup[0].with["node-version-file"], ".nvmrc");
    assert.doesNotMatch(text, /npm|npx|anthropic|claude|github\.event/i);
    const runs = job.steps.filter((step) => step.run !== undefined);
    assert.deepEqual(
      runs.map((step) => step.run.trim()),
      ["node scripts/template-sync.mjs --open"],
    );
    const env = { ...workflow.env, ...job.env, ...runs[0].env };
    assert.equal(env.GH_TOKEN, "${{ secrets.GITHUB_TOKEN }}");
  });

  // A port leaves its own number out; the next port fills it in.
  it("AC-9: the ledger has unique, ordered rows with a port PR or a reason", () => {
    const text = readText("docs/template-sync.md");
    assert.ok(text.split("\n").includes(`Upstream: ${UP}`), "Upstream line");
    const rows = table(text);
    assert.ok(rows.length > 0, "no rows");
    let last = 0;
    for (const row of rows) {
      const id = row["Template PR"];
      assert.match(id, /^#\d+$/);
      assert.ok(
        Number(id.slice(1)) > last,
        `${id} is repeated or out of order`,
      );
      last = Number(id.slice(1));
      assert.match(row.Status, /^(ported|adapted|skipped|pending)$/, id);
      if (/^(ported|adapted)$/.test(row.Status))
        assert.match(row.Port, /^(#\d+)?$/, `${id} has a bad Port`);
      if (row.Status === "skipped") assert.ok(row.Notes, `${id} has no reason`);
    }
  });

  it("AC-9: the script accepts the ledger", () => {
    const file = path.join(repoRoot, "docs/template-sync.md");
    assertPrints(run({ args: ["--ledger", file] }), CURRENT);
  });

  it("AC-7: AGENTS.md names the command, the skill and the ledger, within unchanged limits", () => {
    const text = readText("AGENTS.md");
    const part = (heading) => section(text, heading) ?? "";
    // No closing backtick: a later slice adds a flag to the command.
    assert.ok(
      part("Commands").includes("`node scripts/template-sync.mjs"),
      "Commands does not name node scripts/template-sync.mjs",
    );
    assert.ok(
      table(part("Skills")).some((row) => row.Skill === "`port-template`"),
      "the Skills table has no port-template row",
    );
    assert.ok(
      part("Architecture").includes("template-sync.md"),
      "Architecture does not name template-sync.md",
    );
    assert.equal(readLimit(text, "AGENTS.md size"), 18000);
    const bytes = Buffer.byteLength(text);
    assert.ok(bytes <= 18000, `AGENTS.md is ${bytes} bytes`);
    const lines = text.replace(/\n$/, "").split("\n").length;
    assert.ok(lines < 200, `AGENTS.md has ${lines} lines`);
  });
});
