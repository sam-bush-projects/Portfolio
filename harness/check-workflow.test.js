const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readYaml, readJson, setupNodeSteps } = require("./helpers");

describe("fast-feedback", () => {
  const workflow = readYaml(".github/workflows/check.yml");
  // YAML 1.1 readers treat a bare `on` key as true; the `yaml` package does not.
  const triggers = workflow.on;
  const job = workflow.jobs?.check;

  it("AC-8: check.yml runs on pull_request and push for main", () => {
    assert.deepEqual(triggers.pull_request?.branches, ["main"]);
    assert.deepEqual(triggers.push?.branches, ["main"]);
  });

  it("AC-8: check.yml has a `check` job with a 10-minute timeout", () => {
    assert.ok(job, "jobs.check is missing");
    assert.equal(job["timeout-minutes"], 10);
  });

  it("AC-8: check.yml sets up Node from .nvmrc", () => {
    const steps = setupNodeSteps(workflow);
    assert.equal(steps.length, 1);
    assert.equal(steps[0].with?.["node-version-file"], ".nvmrc");
    assert.equal(steps[0].with?.["node-version"], undefined);
  });

  it("AC-8: check.yml installs with `npm ci`, then runs `npm run check`", () => {
    const runs = job.steps.filter((s) => s.run).map((s) => s.run.trim());
    const ci = runs.indexOf("npm ci");
    const check = runs.indexOf("npm run check");
    assert.ok(ci !== -1, "no `npm ci` step");
    assert.ok(check > ci, "`npm run check` must run after `npm ci`");
  });

  it("AC-8: check.yml only needs read access to the repo", () => {
    assert.deepEqual(workflow.permissions, { contents: "read" });
  });

  it("AC-8: `npm run check` is the check runner", () => {
    assert.equal(
      readJson("package.json").scripts.check,
      "node scripts/check.mjs",
    );
  });
});
