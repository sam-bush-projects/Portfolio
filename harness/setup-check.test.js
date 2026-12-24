const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot, readJson } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const gh = path.join(repoRoot, "test-support/fixtures/setup-check/gh.js");
const RULESET = ".github/rulesets/master.json";
const e = require("../test-support/fixtures/setup-check/edits.js");
const { REPO, LIST, ONE } = e;
let dir;
const git = (...args) => spawnSync("git", args, { cwd: dir, env: cleanEnv() });

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-check-"));
  for (const part of ["scripts", RULESET])
    fs.cpSync(path.join(repoRoot, part), path.join(dir, part), {
      recursive: true,
    });
  const stub = `#!/bin/sh\nexec '${process.execPath}' '${gh}' "$@"\n`;
  fs.writeFileSync(path.join(dir, "gh"), stub, { mode: 0o755 });
  // A PATH with git and no gh.
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" });
  fs.mkdirSync(path.join(dir, "no-gh"));
  fs.symlinkSync(real.stdout.trim(), path.join(dir, "no-gh/git"));
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/o/r.git");
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function run(edit = () => {}, { args = [], origin, bin = "" } = {}) {
  const data = e.matching();
  edit(data, data[ONE]);
  if (!data[ONE].http && Array.isArray(data[LIST]))
    data[LIST] = data[LIST].map((s) => (s.id === 1 ? e.summary(data[ONE]) : s));
  const [json, log] = ["data.json", "log"].map((name) => path.join(dir, name));
  fs.writeFileSync(json, JSON.stringify(data));
  fs.writeFileSync(log, "");
  const url = origin ?? "https://github.com/o/r.git";
  git("remote", "set-url", "origin", url);
  const env = {
    ...cleanEnv(),
    PATH: bin
      ? path.join(dir, bin)
      : `${dir}${path.delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    SETUP_CHECK_FIXTURE: json,
    SETUP_CHECK_LOG: log,
  };
  const argv = ["scripts/setup-check.mjs", ...args];
  const options = { cwd: dir, env, encoding: "utf8" };
  const result = spawnSync(process.execPath, argv, options);
  const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  const lines = result.stdout.split("\n").filter(Boolean);
  const detail = `status ${result.status}\n${result.stdout}${result.stderr}${calls.join("\n")}`;
  return { ...result, calls: calls.map((c) => JSON.parse(c)), lines, detail };
}

const CHECKS = ["ruleset", "secret-scanning", "push-protection"];
// The result lines (ok, fail, skip) of the checks of this slice.
const results = (r, kind) =>
  r.lines.filter((l) =>
    CHECKS.some((c) => l === `${kind} ${c}` || l.startsWith(`${kind} ${c}:`)),
  );

// The exit code, and a last line that counts the lines above it.
function assertExit(r, status) {
  assert.equal(r.status, status, r.detail);
  const counts = ["ok", "fail", "skip", "info"].map(
    (kind) =>
      `${r.lines.filter((l) => l.startsWith(`${kind} `)).length} ${kind}`,
  );
  const last = `setup-check: ${counts.join(", ")}`;
  assert.equal(r.lines.at(-1), last, r.detail);
}

function assertMatches(r) {
  assertExit(r, 0);
  assert.deepEqual(
    results(r, "ok"),
    CHECKS.map((c) => `ok ${c}`),
    r.detail,
  );
}

// Exactly one `fail` line per named check, each naming its problems; exit 1.
function assertFails(r, expected) {
  assertExit(r, 1);
  const fails = r.lines.filter((l) => l.startsWith("fail "));
  assert.equal(fails.length, Object.keys(expected).length, r.detail);
  for (const [name, problems] of Object.entries(expected)) {
    const line = fails.find((l) => l.startsWith(`fail ${name}: `));
    assert.ok(line, r.detail);
    for (const problem of problems) assert.match(line, problem, r.detail);
    assert.ok(!r.lines.includes(`ok ${name}`), r.detail);
  }
}

describe("setup-check", () => {
  it("AC-1: a matching repository is ok, with merge_queue as info, by GET only", () => {
    const r = run();
    assertMatches(r);
    assert.ok(
      r.lines.some((l) => /^info ruleset: .*merge_queue/.test(l)),
      r.detail,
    );
    assert.ok(r.calls.length >= 3, r.detail);
    for (const words of r.calls) {
      const call = words.join(" ");
      const method = /(?:^| )(?:-X|--method)[ =]?(\w+)/.exec(call)?.[1];
      const body = /(?:^| )(-f|-F|--field|--raw-field|--input)/.test(call);
      assert.equal(words[0], "api", r.detail);
      assert.ok(!words.includes("graphql"), r.detail);
      assert.equal(method ?? (body ? "POST" : "GET"), "GET", r.detail);
    }
    const { scripts } = readJson("package.json");
    assert.equal(scripts["setup:check"], "node scripts/setup-check.mjs");
  });

  for (const [from, options] of [
    ["an ssh origin", { origin: "git@github.com:o/r.git" }],
    ["--repo", { args: ["--repo", "o/r"], origin: "https://github.com/x/y" }],
  ])
    it(`AC-1: reads the repository from ${from}`, () =>
      assertMatches(run(undefined, options)));

  for (const [name, edit] of [
    ["names the default branch", e.branches(["refs/heads/trunk"])],
    ["covers all branches", e.branches(["~ALL"])],
    ["is on page 2 of the list", e.onPage2],
  ])
    it(`AC-1: finds a ruleset that ${name}`, () => assertMatches(run(edit)));

  for (const [name, edit] of [
    ["there is no ruleset", (d) => (d[LIST] = [])],
    ["it is disabled", e.ruleset({ enforcement: "disabled" })],
    ["it only evaluates", e.ruleset({ enforcement: "evaluate" })],
    ["it is for another branch", e.branches(["refs/heads/release"])],
    [
      "it excludes the default branch",
      e.branches(["~ALL"], ["refs/heads/trunk"]),
    ],
    ["it excludes ~DEFAULT_BRANCH", e.branches(["~ALL"], ["~DEFAULT_BRANCH"])],
  ])
    it(`AC-2: fails the ruleset when ${name}`, () =>
      assertFails(run(edit), { ruleset: [/active/i] }));

  for (const [name, edit, expected] of [
    [
      "a missing rule",
      e.drop("required_signatures"),
      { ruleset: [/required_signatures/] },
    ],
    [
      "a different parameter",
      e.param("pull_request", { require_code_owner_review: true }),
      { ruleset: [/require_code_owner_review/] },
    ],
    [
      "a missing required check",
      e.param("required_status_checks", {
        required_status_checks: [
          { context: "check", integration_id: 15368 },
          { context: "integration", integration_id: 15368 },
        ],
      }),
      { ruleset: [/required_status_checks/] },
    ],
    ["a bypass actor", e.bypass, { ruleset: [/bypass/i] }],
    [
      "several ruleset problems, on one line",
      e.all(
        e.drop("deletion"),
        e.drop("non_fast_forward"),
        e.param("pull_request", { require_last_push_approval: true }),
        e.bypass,
      ),
      {
        ruleset: [
          /deletion/,
          /non_fast_forward/,
          /require_last_push_approval/,
          /bypass/i,
        ],
      },
    ],
    [
      "a missing rule with bypass_actors hidden",
      e.all(e.hidden, e.drop("deletion")),
      { ruleset: [/deletion/] },
    ],
    [
      "secret scanning off",
      e.off("secret_scanning"),
      { "secret-scanning": [/disabled/] },
    ],
    [
      "push protection off",
      e.off("secret_scanning_push_protection"),
      { "push-protection": [/disabled/] },
    ],
    [
      "two checks failing",
      e.all(e.drop("deletion"), e.off("secret_scanning")),
      { ruleset: [/deletion/], "secret-scanning": [/disabled/] },
    ],
  ])
    it(`AC-2: reports ${name}`, () => assertFails(run(edit), expected));

  for (const [name, options, named, edit] of [
    ["gh is missing", { bin: "no-gh" }, /\bgh\b/],
    ["an unknown flag", { args: ["--nope"] }, /--nope/],
    ["--repo without a value", { args: ["--repo"] }, /--repo/],
    ["a bad --repo", { args: ["--repo", "nonsense"] }, /--repo|nonsense/],
    ["HTTP 403 on the repository", {}, /repos\/o\/r/, REPO],
    ["HTTP 403 on the rulesets list", {}, /rulesets/, LIST],
    ["HTTP 403 on a ruleset", {}, /rulesets\/1/, ONE],
  ])
    it(`AC-3: exits 2 with one line when ${name}`, () => {
      const r = run(edit && ((d) => (d[edit] = { http: 403 })), options);
      assert.equal(r.status, 2, r.detail);
      assert.equal(r.stdout, "", r.detail);
      assert.match(r.stderr, /^setup-check: .+\n$/, r.detail);
      assert.match(r.stderr, named, r.detail);
    });

  for (const [field, edit, skipped] of [
    ["bypass_actors", e.hidden, ["ruleset"]],
    [
      "security_and_analysis",
      (d) => delete d[REPO].security_and_analysis,
      ["secret-scanning", "push-protection"],
    ],
  ])
    it(`AC-4: skips what it can't see without ${field}`, () => {
      const r = run(edit);
      assertExit(r, 0);
      const skips = results(r, "skip");
      assert.equal(skips.length, skipped.length, r.detail);
      for (const name of skipped) {
        const line = new RegExp(`^skip ${name}: \\S`);
        assert.ok(
          skips.some((l) => line.test(l)),
          r.detail,
        );
      }
      assert.deepEqual(
        results(r, "ok"),
        CHECKS.filter((c) => !skipped.includes(c)).map((c) => `ok ${c}`),
        r.detail,
      );
    });
});
