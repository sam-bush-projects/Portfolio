const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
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

// An `if:` of job `fix`, with the `needs` and `steps` outputs it reads.
function holds(expression, outputs) {
  const known = expression.replace(
    /(?:needs|steps)\.([\w-]+)\.outputs\.([\w-]+)/g,
    (_, id, name) => JSON.stringify(outputs[id]?.[name] ?? ""),
  );
  return Boolean(evaluate(known, {}));
}

const actionStep = (job) =>
  job.steps.find((s) => s.uses?.startsWith("anthropics/claude-code-action@"));

// Runs the shell steps of job `fix` up to the Claude step, in a checkout of a PR
// branch on a runner with no git identity. The PR edits push-merge.sh too.
function prepare(t, conflict) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "conflict-fix-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  const config = "[user]\n\tuseConfigOnly = true\n";
  fs.writeFileSync(path.join(root, ".gitconfig"), config);
  const env = { ...cleanEnv(), HOME: root, GIT_CONFIG_NOSYSTEM: "1" };
  delete env.XDG_CONFIG_HOME;
  const options = { cwd: work, env, encoding: "utf8", stdio: "pipe" };
  const git = (...args) => {
    const who = ["-c", "user.name=T", "-c", "user.email=t@example.invalid"];
    return execFileSync("git", [...who, ...args], options).trim();
  };
  const commit = (files) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
      fs.writeFileSync(path.join(work, name), `${text}\n`);
    }
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "c");
  };
  git("init", "-q", "-b", "master");
  commit({ "index.md": "base", "scripts/push-merge.sh": "master's" });
  git("checkout", "-q", "-b", "claude/pr-1");
  const file = conflict ? "index.md" : "pr.md";
  commit({ "scripts/push-merge.sh": "the PR's", [file]: "pr" });
  git("checkout", "-q", "master");
  commit({ "index.md": "master" });
  git("remote", "add", "origin", work);
  git("update-ref", "refs/remotes/origin/master", "master");
  git("checkout", "-q", "claude/pr-1");

  const { fix } = workflow().jobs;
  const values = {
    "matrix.pr.branch": "claude/pr-1",
    "matrix.pr.number": "1",
    "runner.temp": root,
  };
  const fill = (vars = {}) =>
    JSON.parse(
      JSON.stringify(vars).replace(
        /\$\{\{\s*(.*?)\s*\}\}/g,
        (_, e) => values[e] ?? "",
      ),
    );
  const output = path.join(root, "output");
  const runner = { RUNNER_TEMP: root, GITHUB_OUTPUT: output };
  runner.GITHUB_STEP_SUMMARY = path.join(root, "summary");
  const outputs = {};
  for (const step of fix.steps.slice(0, fix.steps.indexOf(actionStep(fix)))) {
    if (!step.run || (step.if && !holds(step.if, outputs))) continue;
    fs.writeFileSync(output, "");
    const vars = { ...env, ...fill(fix.env), ...fill(step.env), ...runner };
    const result = spawnSync("bash", ["-e", "-c", step.run], {
      ...options,
      env: vars,
    });
    assert.equal(result.status, 0, `${step.name}: ${result.stderr}`);
    const lines = fs.readFileSync(output, "utf8").matchAll(/^([\w-]+)=(.*)$/gm);
    outputs[step.id] = Object.fromEntries([...lines].map((m) => [m[1], m[2]]));
  }
  const unmerged = git("diff", "--name-only", "--diff-filter=U");
  const copy = path.join(root, "push-merge.sh");
  return { fix, outputs, unmerged, copy };
}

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

  it("AC-6: fix takes one listed PR at a time, for 15 minutes, with a read-only job token", () => {
    const { fix } = workflow().jobs;
    assert.ok(fix, "job `fix` is missing");
    assert.deepEqual([fix.needs].flat(), ["find"]);
    const listed = (prs) => holds(fix.if, { find: { prs } });
    assert.ok(listed('[{"number":1}]'));
    assert.ok(!listed("[]") && !listed(""));
    assert.equal(fix.strategy["max-parallel"], 1);
    assert.equal(fix.strategy["fail-fast"], false);
    assert.match(
      fix.strategy.matrix.pr,
      /^\$\{\{\s*fromJSON\(needs\.find\.outputs\.prs\)\s*\}\}$/,
    );
    assert.equal(fix["timeout-minutes"], 15);
    assert.deepEqual(fix.permissions, {
      contents: "read",
      "id-token": "write",
    });
    const checkout = fix.steps.find((s) =>
      s.uses?.startsWith("actions/checkout@"),
    );
    assert.match(checkout.with.ref, /matrix\.pr\.branch/);
    assert.equal(checkout.with["fetch-depth"], 0);
    assert.equal(checkout.with["persist-credentials"], false);
    for (const step of fix.steps)
      assert.doesNotMatch(step.run ?? "", /\$\{\{/, step.name);
    const { env } = actionStep(fix);
    assert.match({ ...fix.env, ...env }.BRANCH, /matrix\.pr\.branch/);
  });

  it("AC-6: Claude runs as its app, with user settings only, 20 turns and only the listed tools", () => {
    const { fix } = workflow().jobs;
    assert.ok(fix, "job `fix` is missing");
    const action = actionStep(fix);
    assert.equal(action.uses, "anthropics/claude-code-action@v1");
    assert.match(
      action.with.claude_code_oauth_token,
      /secrets\.CLAUDE_CODE_OAUTH_TOKEN/,
    );
    assert.equal(action.with.github_token, undefined);
    assert.equal(action.with.allowed_bots, "github-merge-queue[bot]");
    assert.doesNotMatch(JSON.stringify(action), /matrix\.pr\.files/);
    const args = [
      ...action.with.claude_args.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g),
    ].map((m) => m[1] ?? m[2] ?? m[3]);
    const value = (flag) =>
      args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
    assert.ok(args.includes("--strict-mcp-config"));
    assert.equal(value("--setting-sources"), "user");
    assert.equal(value("--max-turns"), "20");
    assert.equal(value("--model"), "sonnet");
    assert.equal(value("--permission-mode"), "default");
    // `Bash(git add:*)` and `Bash(git add *)` mean the same.
    const tools = value("--allowedTools")
      .split(",")
      .map((tool) => tool.trim().replace(/:\*\)$/, " *)"));
    const git = ["status", "diff", "log", "show", "add"];
    const allowed = [
      ...["Read", "Edit", "Grep", "Glob"],
      ...git.map((name) => `Bash(git ${name} *)`),
      "Bash(bash ${{ runner.temp }}/push-merge.sh)",
    ];
    assert.deepEqual(tools.sort(), allowed.sort());
    const { sandbox, permissions } = JSON.parse(value("--settings"));
    assert.equal(sandbox.enabled, false);
    const denied = [
      /^Bash\(npm[ :]/,
      /^Bash\(npx[ :]/,
      /^Bash\(node[ :]/,
      /^Edit\(\/\$\{\{ runner\.temp \}\}\/\*\*\)$/,
      /^Edit\(\.git\/\*\*\)$/,
      /^Bash\(git.*--output/,
    ];
    for (const rule of denied)
      assert.ok(
        permissions.deny.some((entry) => rule.test(entry)),
        `no deny rule like ${rule}`,
      );
  });

  it("AC-6: only a conflicting merge reaches Claude, with push-merge.sh copied from origin/master", (t) => {
    assert.ok(workflow().jobs.fix, "job `fix` is missing");
    const { fix, outputs, unmerged, copy } = prepare(t, true);
    assert.equal(unmerged, "index.md");
    assert.equal(fs.readFileSync(copy, "utf8"), "master's\n");
    const gate = actionStep(fix).if;
    assert.match(gate, /steps\./);
    assert.ok(holds(gate, outputs), "Claude should run");
    assert.ok(!holds(gate, prepare(t, false).outputs), "Claude should not run");
  });
});
