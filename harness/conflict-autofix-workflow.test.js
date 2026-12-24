const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readYaml, exists } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const WORKFLOW = ".github/workflows/conflict-autofix.yml";

function workflow() {
  assert.ok(exists(WORKFLOW), `${WORKFLOW} is missing`);
  return readYaml(WORKFLOW);
}

// Evaluates a GitHub expression; enough for `if:` and `concurrency.group`.
function evaluate(expression, github) {
  const js = expression
    .replace(/^\$\{\{|\}\}$/g, "")
    .replace(/(?<=[a-z_])\.(?=[a-z_])/gi, "?.");
  const format = (text, ...args) =>
    text.replace(/\{(\d)\}/g, (_, i) => args[i]);
  return new Function("github", "format", `return (${js})`)(github, format);
}

// The `github` context of a run started by a `Check` run for `event`, or by hand.
const after = (event, run_id) => ({
  event_name: "workflow_run",
  run_id,
  event: { workflow_run: { event } },
});
const manual = { event_name: "workflow_dispatch", run_id: 9, event: {} };

describe("conflict-autofix", () => {
  it("AC-3: only a push run of Check or a manual run starts find and takes the concurrency group", () => {
    const { on, jobs, concurrency = jobs.find.concurrency } = workflow();
    assert.equal(
      Object.keys(on).sort().join(),
      "workflow_dispatch,workflow_run",
    );
    assert.deepEqual(on.workflow_run, {
      workflows: ["Check"],
      types: ["requested"],
      branches: ["master"],
    });
    assert.notEqual(on.workflow_dispatch.inputs.pr.required, true);
    const group = (github) =>
      concurrency.group.replace(/\$\{\{.*?\}\}/g, (e) => evaluate(e, github));
    const real = group(after("push", 1));
    assert.equal(group(manual), real);
    assert.equal(concurrency["cancel-in-progress"], false);
    for (const github of [after("push", 1), manual])
      assert.ok(evaluate(jobs.find.if, github), github.event_name);
    for (const event of ["pull_request", "schedule"]) {
      assert.ok(!evaluate(jobs.find.if, after(event, 2)), event);
      assert.notEqual(group(after(event, 2)), real, event);
    }
  });

  it("AC-3: find is read-only, checks out the default branch and runs the script", () => {
    const { find } = workflow().jobs;
    assert.deepEqual(find.permissions, {
      contents: "read",
      "pull-requests": "read",
    });
    assert.equal(find["timeout-minutes"], 5);
    assert.equal(find.outputs.prs, "${{ steps.list.outputs.prs }}");
    const checkout = find.steps.find((s) =>
      s.uses?.startsWith("actions/checkout@"),
    );
    assert.match(checkout.with.ref, /default_branch|^master$/);
    assert.equal(checkout.with["fetch-depth"], 0);
    const { env, run } = find.steps.find((s) => s.id === "list");
    assert.match(env.HAS_SECRET, /secrets\.CLAUDE_CODE_OAUTH_TOKEN/);
    assert.match(env.ONLY, /inputs\.pr\b/);
    assert.match(env.GH_TOKEN, /secrets\.GITHUB_TOKEN|github\.token/);
    assert.match(run, /node scripts\/conflict-autofix\.mjs --list/);
    assert.doesNotMatch(run, /\$\{\{/);
  });

  it("AC-3: the list step is off without the secret, and with it fetches the PR heads and lists them", (t) => {
    const { run } = workflow().jobs.find.steps.find((s) => s.id === "list");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conflict-list-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const read = (name) =>
      fs.existsSync(path.join(dir, name))
        ? fs.readFileSync(path.join(dir, name), "utf8")
        : "";
    // Stubs log their arguments: gh returns one open PR, node stands in for the script.
    const stub = (name, body = "") => {
      const text = `#!/bin/sh\necho "$@" >> "${dir}/${name}.log"\n${body}\n`;
      fs.writeFileSync(path.join(dir, name), text, { mode: 0o755 });
    };
    const open = `'[{"number":1}]'`;
    stub(
      "gh",
      `case " $* " in *" --slurp "*) echo '['${open}']' ;; *) echo ${open} ;; esac`,
    );
    stub("git");
    stub("node", `echo ${open}`);
    const step = (HAS_SECRET, ONLY = "") => {
      const env = {
        ...cleanEnv(),
        PATH: `${dir}${path.delimiter}${process.env.PATH}`,
        GITHUB_OUTPUT: path.join(dir, "output"),
        GITHUB_STEP_SUMMARY: path.join(dir, "summary"),
        GITHUB_REPOSITORY: "acme/site",
        HAS_SECRET,
        ONLY,
      };
      const options = { cwd: dir, env, encoding: "utf8" };
      const result = spawnSync("bash", ["-ec", run], options);
      assert.equal(result.status, 0, result.stderr);
    };
    step("false");
    assert.match(read("summary"), /secret|CLAUDE_CODE_OAUTH_TOKEN/i);
    assert.equal(read("gh.log") + read("output"), "");
    step("true");
    assert.match(read("output"), /^prs=\[\{"number":1\}\]$/m);
    assert.match(
      read("git.log"),
      /refs\/pull\/1\/head:refs\/remotes\/origin\/pr\/1\b/,
    );
    step("true", "2");
    assert.match(read("node.log"), /--list --only 2$/m);
  });
});
