const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot, readText, readLimit, section, table } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

// The fake gh is shared with setup-check.test.js, hence its variable names.
const gh = path.join(repoRoot, "test-support/fixtures/setup-check/gh.js");
const script = path.join(repoRoot, "scripts/template-sync.mjs");
const UP = "sam-bush-projects/ai-bootstrap";
const TEMPLATE = `repos/${UP}`;
const PULLS = `${TEMPLATE}/pulls`;
const ISSUES = "repos/o/r/issues";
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

  // Slice 3 builds --open and replaces this case.
  it("AC-4: exits 1 with one line when --open is not built yet", () => {
    const r = run({ args: ["--open"] });
    assertError(r, "--open", "not built yet");
    assert.deepEqual(r.calls, []);
  });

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
        assert.match(row.Port, /^#\d+$/, `${id} names no port PR`);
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
