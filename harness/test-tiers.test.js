const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  repoRoot,
  readText,
  readJson,
  readYaml,
  exists,
  section,
  table,
  setupNodeSteps,
} = require("./helpers");

/** Quoted glob arguments of an npm script, e.g. node --test "a/**" "b/**". */
function quotedGlobs(script) {
  return [...script.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/** Files matched by `patterns` relative to `cwd` (repo-relative results). */
function globFiles(cwd, patterns) {
  const base = path.join(repoRoot, cwd);
  return patterns.flatMap((pattern) =>
    fs
      .globSync(pattern, {
        cwd: base,
        exclude: (p) => p.includes("node_modules"),
      })
      .map((file) => path.join(cwd, file)),
  );
}

function filesUnder(dir) {
  const out = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(repoRoot, rel), {
      withFileTypes: true,
    })) {
      const child = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(child);
      else out.push(child);
    }
  };
  if (exists(dir)) walk(dir);
  return out;
}

function assertWorkflowBasics(file, timeout) {
  const workflow = readYaml(file);
  assert.deepEqual(
    workflow.on.pull_request?.branches,
    ["master"],
    `${file}: pull_request`,
  );
  assert.deepEqual(workflow.on.push?.branches, ["master"], `${file}: push`);
  assert.deepEqual(
    workflow.permissions,
    { contents: "read" },
    `${file}: permissions`,
  );
  const jobs = Object.values(workflow.jobs);
  assert.equal(jobs.length, 1, `${file}: expected one job`);
  const [job] = jobs;
  assert.equal(job["timeout-minutes"], timeout, `${file}: timeout-minutes`);
  const nodeSteps = setupNodeSteps(workflow);
  assert.equal(nodeSteps.length, 1, `${file}: one setup-node step`);
  assert.equal(nodeSteps[0].with?.["node-version-file"], ".nvmrc");
  const runs = job.steps.filter((s) => s.run).map((s) => s.run.trim());
  assert.ok(runs.includes("npm ci"), `${file}: no npm ci step`);
  return { workflow, job, runs };
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/;

describe("test-pyramid", () => {
  it("AC-11: unit test scripts never pick up integration or e2e tests", () => {
    const root = readJson("package.json").scripts;
    const backend = readJson("backend/package.json").scripts;
    const unitFiles = [
      ...globFiles(".", quotedGlobs(root["test:root"])),
      ...globFiles("backend", quotedGlobs(backend.test)),
    ];
    assert.ok(unitFiles.length > 0, "no unit test files matched");
    for (const file of unitFiles) {
      assert.ok(
        !file.startsWith(`backend${path.sep}test-int`) &&
          !file.startsWith("playwright"),
        `unit script matches ${file}`,
      );
    }
    assert.match(
      readText("frontend/vitest.config.ts"),
      /include:\s*\[\s*"src\/\*\*\/\*\.test\.\{ts,tsx\}"\s*\]/,
      "frontend Vitest must only include src/**/*.test.{ts,tsx}",
    );
    assert.ok(
      !root.test.includes("test:int"),
      "npm test must not run integration tests",
    );
    assert.ok(!root.test.includes("test:e2e"), "npm test must not run e2e");
  });

  it("AC-13: e2e tests stay on loopback and block every other origin", () => {
    const config = readText("playwright.config.ts");
    const baseURL = /baseURL:\s*"([^"]+)"/.exec(config)?.[1];
    assert.ok(baseURL, "playwright.config.ts has no baseURL");
    assert.match(new URL(baseURL).hostname, LOOPBACK);

    const fixtures = readText("playwright/fixtures.ts");
    assert.match(fixtures, /page\.route\(/, "fixtures.ts must route requests");
    assert.match(
      fixtures,
      /\.abort\(/,
      "fixtures.ts must abort non-loopback requests",
    );

    for (const file of filesUnder("playwright")) {
      const source = readText(file);
      if (file.endsWith(".spec.ts")) {
        assert.doesNotMatch(
          source,
          /from "@playwright\/test"/,
          `${file}: import test/expect from "../fixtures", not "@playwright/test"`,
        );
      }
      for (const [url] of source.matchAll(/https?:\/\/[^\s"'`)]+/g)) {
        assert.match(
          new URL(url).hostname,
          LOOPBACK,
          `${file}: non-local URL ${url}`,
        );
      }
    }
  });

  it("AC-14: integration.yml runs test:int against a postgres:16-alpine service on 15432", () => {
    const { job, runs } = assertWorkflowBasics(
      ".github/workflows/integration.yml",
      10,
    );
    const postgres = job.services?.postgres;
    assert.equal(postgres?.image, "postgres:16-alpine");
    assert.ok(
      (postgres?.ports ?? []).includes("15432:5432"),
      "postgres service must map 15432:5432",
    );
    assert.ok(runs.includes("npm run test:int"), "no `npm run test:int` step");
  });

  // Linux hands out ports 32768-60999 to outgoing connections, so a database
  // port in that range is sometimes taken when Docker starts the container.
  it("AC-14: every test database port is below Linux's outgoing range", () => {
    const { job } = assertWorkflowBasics(
      ".github/workflows/integration.yml",
      10,
    );
    const compose = readYaml("compose.test.yml");
    const url = job.steps.find((s) => s.run === "npm run test:int")?.env
      ?.TEST_DATABASE_URL;
    const ports = [
      ...job.services.postgres.ports,
      ...compose.services.postgres.ports,
    ].map((mapping) => Number(mapping.split(":").at(-2)));
    ports.push(Number(new URL(url).port));
    assert.equal(ports.length, 3);
    for (const port of ports) {
      assert.equal(port, ports[0], "the workflow and compose ports differ");
      assert.ok(port > 0 && port < 32768, `${port} is not below 32768`);
    }
  });

  it("AC-14: e2e.yml installs chromium and runs test:e2e", () => {
    const { runs } = assertWorkflowBasics(".github/workflows/e2e.yml", 15);
    assert.ok(
      runs.some((r) => /playwright install --with-deps chromium/.test(r)),
      "no playwright browser install step",
    );
    assert.ok(runs.includes("npm run test:e2e"), "no `npm run test:e2e` step");
    assert.ok(
      !exists(".github/workflows/playwright.yml"),
      "playwright.yml must be gone",
    );
  });

  it("AC-15: legacy browser tests and their packages are gone", () => {
    for (const file of [
      "cypress",
      "cypress.config.ts",
      "selenium",
      "e2e-spec.js",
      "playwright/tests/test-1.spec.ts",
    ]) {
      assert.ok(!exists(file), `${file} must be deleted`);
    }
    for (const pkg of [
      "package.json",
      "frontend/package.json",
      "backend/package.json",
    ]) {
      const json = readJson(pkg);
      const deps = { ...json.dependencies, ...json.devDependencies };
      for (const name of ["cypress", "selenium", "chance"]) {
        assert.ok(!(name in deps), `${pkg} still depends on ${name}`);
      }
    }
  });

  it("AC-16: docs/testing.md lists the four tiers with real commands and the lowest-tier rule", () => {
    const doc = readText("docs/testing.md");
    const rows = table(section(doc, "Tiers") ?? "");
    const scripts = readJson("package.json").scripts;
    for (const tier of ["unit", "fixture", "integration", "end-to-end"]) {
      const row = rows.find((r) => r.Tier?.toLowerCase() === tier);
      assert.ok(row, `docs/testing.md: no row for tier "${tier}"`);
      const command = /npm run ([\w:.-]+)/.exec(row.Command ?? "")?.[1];
      assert.ok(
        command && command in scripts,
        `tier "${tier}": command "${row.Command}" is not a root script`,
      );
    }
    assert.match(
      doc,
      /lowest tier/i,
      "docs/testing.md must state the lowest-tier rule",
    );
  });
});
