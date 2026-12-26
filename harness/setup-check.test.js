const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot, readJson, section, table } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const gh = path.join(repoRoot, "test-support/fixtures/setup-check/gh.js");
const RULESET = ".github/rulesets/master.json";
const e = require("../test-support/fixtures/setup-check/edits.js");
const { REPO, LIST, ONE, CODEQL, WORKFLOWS, SECRETS, REPO_SECRETS } = e;
const IMAGES = ".github/workflows/images.yml";
const INDEX = "docs/specs/README.md";
const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");
// A made-up spec index, one row per slug.
const index = (rows) =>
  [
    "## Index\n\n| Spec | Phase | Packages | Status |\n| --- | --- | --- | --- |",
    ...Object.entries(rows).map(
      ([slug, status]) =>
        `| [${slug}](${slug}.md) | harness | root | ${status} |`,
    ),
  ].join("\n");
let dir;
const git = (...args) => spawnSync("git", args, { cwd: dir, env: cleanEnv() });

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-check-"));
  fs.mkdirSync(path.join(dir, "docs/specs"), { recursive: true });
  for (const part of ["scripts", RULESET, IMAGES])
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

function run(
  edit = () => {},
  { args = [], origin, bin = "", images = read(IMAGES), rows } = {},
) {
  fs.writeFileSync(path.join(dir, IMAGES), images);
  const specs = index(rows ?? { done: "implemented" });
  fs.writeFileSync(path.join(dir, INDEX), specs);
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

  const assertOk = (r, ...names) => {
    assertExit(r, 0);
    for (const name of names)
      assert.ok(r.lines.includes(`ok ${name}`), r.detail);
  };
  // Exit 2, one stderr line naming the call, nothing on stdout.
  const assertStops = (r, named) => {
    assert.equal(r.status, 2, r.detail);
    assert.equal(r.stdout, "", r.detail);
    assert.match(r.stderr, /^setup-check: .+\n$/, r.detail);
    assert.match(r.stderr, named, r.detail);
  };

  it("AC-5: configured CodeQL and active workflows are ok", () =>
    assertOk(run(), "codeql", "workflows"));

  it("AC-5: finds the workflows on page 2", () =>
    assertOk(run(e.workflowsOnPage2), "workflows"));

  it("AC-5: fails CodeQL that isn't configured, naming the state", () => {
    const r = run((d) => (d[CODEQL].state = "not-configured"));
    assertFails(r, { codeql: [/not-configured/] });
  });

  const six = [
    "check",
    "integration",
    "e2e",
    "images",
    "retro",
    "template-sync",
  ];
  for (const [name, broken, edits] of [
    ...six.map((file) => [
      `${file} is disabled`,
      [file],
      [e.workflow(file, "disabled_manually")],
    ]),
    [
      "retro is off for inactivity",
      ["retro"],
      [e.workflow("retro", "disabled_inactivity")],
    ],
    ["integration is missing", ["integration"], [e.workflow("integration")]],
    [
      "one is disabled and one missing",
      ["e2e", "images"],
      [e.workflow("e2e", "disabled_manually"), e.workflow("images")],
    ],
  ])
    it(`AC-5: fails the workflows when ${name}`, () => {
      const r = run(e.all(...edits));
      const named = (file) => new RegExp(`\\b${file}\\b`);
      assertFails(r, { workflows: broken.map(named) });
      const line = r.lines.find((l) => l.startsWith("fail workflows: "));
      for (const file of six.filter((f) => !broken.includes(f)))
        assert.doesNotMatch(line, named(file), r.detail);
    });

  it("AC-5: exits 2 when the workflows call fails", () =>
    assertStops(
      run((d) => (d[WORKFLOWS] = { http: 403 })),
      /actions\/workflows/,
    ));

  it("AC-6: every secret images.yml reads is present", () =>
    assertOk(run(), "production-secrets"));

  it("AC-6: accepts secrets set for the whole repository", () => {
    const names = ["KUBECONFIG", "CLOUDFLARE_TUNNEL_TOKEN"];
    const edit = e.all(
      e.withoutSecrets(...names),
      e.repositorySecrets(...names),
    );
    assertOk(run(edit), "production-secrets");
  });

  it("AC-6: fails only the secret set in neither place", () => {
    const edit = e.all(
      e.withoutSecrets("KUBECONFIG", "CLOUDFLARE_TUNNEL_TOKEN"),
      e.repositorySecrets("CLOUDFLARE_TUNNEL_TOKEN"),
    );
    const r = run(edit);
    assertFails(r, { "production-secrets": [/KUBECONFIG/] });
    assert.doesNotMatch(r.stdout, /CLOUDFLARE_TUNNEL_TOKEN/, r.detail);
  });

  const newSecret = "\n          DSN: ${{ secrets.NEW_DSN }}";
  const grown = read(IMAGES).replace(
    /TUNNEL_TOKEN: \$\{\{.*/,
    `$&${newSecret}`,
  );
  for (const [name, missing, edit, options] of [
    ["the tunnel token is missing", ["CLOUDFLARE_TUNNEL_TOKEN"]],
    ["two are missing", ["CLOUDFLARE_TUNNEL_TOKEN", "KUBECONFIG"]],
    ["images.yml reads a new one", ["NEW_DSN"], () => {}, { images: grown }],
  ])
    it(`AC-6: fails production-secrets when ${name}`, () => {
      const r = run(edit ?? e.withoutSecrets(...missing), options);
      const named = missing.map((s) => new RegExp(s));
      assertFails(r, { "production-secrets": named });
      assert.doesNotMatch(r.stdout, /GITHUB_TOKEN/, r.detail);
    });

  for (const [check, api] of [
    ["production-secrets", SECRETS],
    ["production-secrets", REPO_SECRETS],
    ["codeql", CODEQL],
  ]) {
    for (const http of [403, 404])
      it(`AC-6: skips ${check} on HTTP ${http} from ${api}`, () => {
        const r = run((d) => (d[api] = { http }));
        assertExit(r, 0);
        const skip = new RegExp(`^skip ${check}: \\S`);
        assert.ok(
          r.lines.some((l) => skip.test(l)),
          r.detail,
        );
        assert.ok(!r.lines.includes(`ok ${check}`), r.detail);
      });
    it(`AC-6: exits 2 on HTTP 500 from ${api}`, () =>
      assertStops(
        run((d) => (d[api] = { http: 500 })),
        new RegExp(api),
      ));
  }

  const infos = (r, name) =>
    r.lines.filter((l) => l.startsWith(`info ${name}: `));

  it("AC-7: lists pending and after-merge rows, not slices or done ones", () => {
    const rows = {
      waiting: "approved (AC-6, AC-7 pending)",
      merged: "approved (AC-5, AC-6 after merge)",
      sliced: "approved (AC-5 to AC-9 pending, slice 2)",
      slices: "approved (AC-3 to AC-9 pending, slices 1 to 3)",
      done: "implemented",
      mixed: "approved (AC-10 pending after merge; AC-11 pending, slice 4)",
    };
    const r = run(undefined, { rows });
    assertExit(r, 0);
    const lines = infos(r, "live-procedures");
    const expected = {
      waiting: /AC-6, AC-7 pending/,
      merged: /AC-5, AC-6 after merge/,
      mixed: /AC-10 pending after merge/,
    };
    assert.equal(lines.length, Object.keys(expected).length, r.detail);
    for (const [slug, part] of Object.entries(expected)) {
      const start = `info live-procedures: ${slug}: `;
      const line = lines.find((l) => l.startsWith(start));
      assert.match(line ?? "", part, r.detail);
      assert.doesNotMatch(line, /AC-11|slice/, r.detail);
    }
  });

  for (const state of ["disabled_manually", "active"])
    it(`AC-7: reports ai-review as ${state} in one info line`, () => {
      const r = run(e.workflow("ai-review", state));
      assertExit(r, 0);
      assert.deepEqual(
        infos(r, "ai-review"),
        [`info ai-review: ${state}`],
        r.detail,
      );
    });

  // The text under one `## ` heading.
  const section = (file, heading) => {
    const found = read(file)
      .split(/^## /m)
      .find((part) => part.startsWith(`${heading}\n`));
    assert.ok(found, `${file} has no "## ${heading}"`);
    return found;
  };
  // A ledger table's rows, as cells.
  const table = (heading) => {
    const [head, , ...rows] = section("docs/setup.md", heading)
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .map((line) =>
        line
          .split(/(?<!\\)\|/)
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
    const columns = ["Step", "Command (human)", "Verify", "State"];
    assert.deepEqual(head, columns, heading);
    assert.ok(rows.length, `${heading} has no rows`);
    return rows;
  };

  it("AC-8: the ledger has three tables with a State in every row", () => {
    const state =
      /^(done \d{4}-\d{2}-\d{2}|not done|not checked|off by choice)$/;
    for (const heading of [
      "Repository settings",
      "Production deploy",
      "Machines",
    ])
      for (const row of table(heading)) {
        assert.equal(row.length, 4, row.join(" | "));
        assert.match(row[3], state, row.join(" | "));
      }
    const ledger = read("docs/setup.md");
    assert.doesNotMatch(ledger, /\b(\d{1,3}\.){3}\d{1,3}\b/);
    for (const spec of ["k8s-deploy", "public-cutover"])
      assert.ok(ledger.includes(`(specs/${spec}.md)`), spec);
    const warns = (line) =>
      /master\.json/.test(line) &&
      /merge queue/i.test(line) &&
      /\boff\b/.test(line);
    const settings = section("docs/setup.md", "Repository settings");
    assert.ok(settings.split("\n").some(warns), "no merge queue warning");
  });

  it("AC-8: the ledger has a row for every secret images.yml reads", () => {
    const names = new Set(read(IMAGES).match(/(?<=\bsecrets\.)\w+/g));
    names.delete("GITHUB_TOKEN");
    const steps = table("Production deploy").map(([step]) => step);
    for (const name of names)
      assert.ok(
        steps.some((step) => step.includes(name)),
        name,
      );
  });

  it("AC-8: AGENTS.md and the retro skill point at the command and ledger", () => {
    const agents = read("AGENTS.md");
    assert.ok(agents.includes("npm run setup:check"));
    assert.ok(agents.includes("](docs/setup.md)"));
    assert.match(agents, /^.*\bPR\b.*human.*step.*\brow\b.*$/im);
    const steps = section(".claude/skills/retro/SKILL.md", "Steps");
    assert.ok(steps.includes("npm run setup:check"));
    assert.match(steps, /\bfail\b.*finding/i);
  });
});

describe("template-sync", () => {
  for (const [name, state] of [
    ["is disabled", "disabled_manually"],
    ["is off for inactivity", "disabled_inactivity"],
    ["is missing", undefined],
  ])
    it(`AC-11: fails the workflows when template-sync ${name}`, () => {
      const r = run(e.workflow("template-sync", state));
      assertFails(r, { workflows: [/\btemplate-sync\b/] });
    });

  it("AC-11: docs/setup.md has the label and workflow rows", () => {
    const text = read("docs/setup.md");
    const rows = table(section(text, "Repository settings") ?? "");
    assert.ok(
      rows.some((row) =>
        row["Command (human)"].includes("gh label create template-sync"),
      ),
      "no row creates the template-sync label",
    );
    const workflows = rows.find((row) => row.Step.startsWith("Workflows"));
    assert.match(workflows?.Step ?? "", /`template-sync`/);
  });
});
