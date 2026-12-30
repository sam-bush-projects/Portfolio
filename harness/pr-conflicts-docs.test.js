const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  exists,
  readJson,
  readText,
  readYaml,
  repoRoot,
  section,
} = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const WORKFLOW = ".github/workflows/pr-conflicts.yml";
const STUB = path.join(
  repoRoot,
  "test-support/fixtures/conflict-autofix/gh-report.js",
);
const STEP_STUBS = path.join(
  repoRoot,
  "test-support/fixtures/pr-conflicts/stubs.js",
);
const MARKER = "<!-- pr-conflicts -->";

function workflow() {
  assert.ok(exists(WORKFLOW), `${WORKFLOW} is missing`);
  return readYaml(WORKFLOW);
}

const steps = () => workflow().jobs["pr-conflicts"].steps;
const stepWhere = (matches, what) => {
  const found = steps().find(matches);
  assert.ok(found, `the workflow has no ${what}`);
  return found;
};
const guardStep = () => stepWhere((s) => s.id === "script", "step `script`");
const findStep = () =>
  stepWhere(
    (s) => s.run?.includes("result.json") && s.run.includes("--all"),
    "find step",
  );
const commentStep = () =>
  stepWhere((s) => s.name === "Write the conflict comments", "comment step");

// Whether a step's `if:` holds for a PR from `head`, with the guard's output.
function runs(step, head, ready = "true") {
  const js = String(step.if ?? "true")
    .replace(/^\$\{\{|\}\}$/g, "")
    .replace(/steps\.script\.outputs\.ready/g, JSON.stringify(ready))
    .replace(/(?<=[a-z_])\.(?=[a-z_])/gi, "?.");
  const repo = { full_name: head };
  const github = {
    repository: "acme/site",
    event: { pull_request: { head: { repo } } },
  };
  return Boolean(new Function("github", `return (${js})`)(github));
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-conflicts-ci-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function shell(step, cwd, env) {
  return spawnSync("bash", ["-e", "-c", step.run], {
    cwd,
    env: { ...cleanEnv(), ...env },
    encoding: "utf8",
  });
}

// Runs the comment step for open PR #1 against the gh stub.
function comment(t, comments, result) {
  const dir = tempDir(t);
  const file = (name) => path.join(dir, name);
  const gh = `#!/bin/sh\nexec "${process.execPath}" "${STUB}" "$@"\n`;
  fs.writeFileSync(file("gh"), gh, { mode: 0o755 });
  const state = { comments, labels: [], calls: [] };
  fs.writeFileSync(file("state.json"), JSON.stringify(state));
  fs.writeFileSync(file("open.txt"), "1\n");
  const full = { mainConflicts: [], comments: {}, ...result };
  fs.writeFileSync(file("result.json"), JSON.stringify(full));
  const step = commentStep();
  const ran = shell(step, dir, {
    GH_TOKEN: "stub",
    GITHUB_REPOSITORY: "acme/site",
    GITHUB_STEP_SUMMARY: file("summary"),
    STUB_STATE: file("state.json"),
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
  });
  assert.equal(ran.status, 0, ran.stderr);
  const after = JSON.parse(fs.readFileSync(file("state.json"), "utf8"));
  for (const { args } of after.calls) assert.equal(args[0], "api");
  return {
    comments: after.comments,
    writes: after.calls.filter((c) => c.method !== "GET").map((c) => c.method),
  };
}

// Runs the find step, then the comment step, with open PRs #1, #2 and #3, where
// the first `fails` fetches of #2's ref fail. #2 already has a comment.
function findAndComment(t, fails) {
  const dir = tempDir(t);
  const file = (name) => path.join(dir, name);
  for (const tool of ["gh", "git", "node", "sleep"]) {
    // git can read stdin (over ssh, say), so its stub drains it.
    const drain = tool === "git" ? "cat > /dev/null\n" : "";
    const run = `exec "${process.execPath}" "${STEP_STUBS}" ${tool} "$@"`;
    fs.writeFileSync(file(tool), `#!/bin/sh\n${drain}${run}\n`, {
      mode: 0o755,
    });
  }
  const bot = { login: "github-actions[bot]" };
  const earlier = { id: 20, body: `${MARKER}\n\nearlier`, user: bot };
  fs.writeFileSync(file("state.json"), JSON.stringify({ 2: [earlier] }));
  fs.writeFileSync(file("log"), "");
  const env = {
    GH_TOKEN: "stub",
    GITHUB_REPOSITORY: "acme/site",
    GITHUB_STEP_SUMMARY: file("summary"),
    STUB_LOG: file("log"),
    STUB_STATE: file("state.json"),
    STUB_FAILS: String(fails),
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
  };
  for (const step of [findStep(), commentStep()]) {
    const ran = shell(step, dir, env);
    assert.equal(ran.status, 0, `${step.name}: ${ran.stderr}`);
  }

  const log = fs
    .readFileSync(file("log"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  // Where in the log each fetch of PR #n's ref is.
  const fetches = (n) =>
    log.flatMap(([tool, command, ...args], at) =>
      tool === "git" &&
      command === "fetch" &&
      args.includes(`+refs/pull/${n}/head:refs/remotes/origin/pr/${n}`)
        ? [at]
        : [],
    );
  return {
    log,
    fetches,
    // What ran between one fetch of #2's ref and the next.
    between: fetches(2)
      .slice(1)
      .map((at, i) => log.slice(fetches(2)[i] + 1, at)),
    sleeps: log.filter(([tool]) => tool === "sleep"),
    script: log
      .filter(([tool]) => tool === "node")
      .map((call) => call.slice(1)),
    summary: fs.readFileSync(file("summary"), "utf8"),
    comments: JSON.parse(fs.readFileSync(file("state.json"), "utf8")),
    earlier,
  };
}

const checkAll = (...numbers) => [
  "scripts/pr-conflicts.mjs",
  "--all",
  "--json",
  ...numbers.map((n) => `origin/pr/${n}`),
];
const WAIT = ["sleep", "5"];

const COMMANDS = [
  `gh api 'repos/{owner}/{repo}/pulls?state=open&base=master&per_page=100' --jq '.[] | select(.head.repo.full_name == .base.repo.full_name) | .number'`,
  "git fetch origin +refs/pull/<n>/head:refs/remotes/origin/pr/<n> ...",
  "node scripts/pr-conflicts.mjs origin/pr/<n> ...",
];

function step(number) {
  const skill = readText(".claude/skills/open-pr/SKILL.md");
  const found = section(skill, "Steps")
    .split(/^(?=\d+\. )/m)
    .find((text) => text.startsWith(`${number}. `));
  assert.ok(found, `open-pr has no step ${number}`);
  return found;
}

describe("cross-pr-conflicts", () => {
  it("AC-3: open-pr step 7 runs the three commands before the push", () => {
    const text = step(7);
    let at = -1;
    for (const command of COMMANDS) {
      const next = text.indexOf(command, at + 1);
      assert.ok(next > at, `step 7 lacks, or misorders: ${command}`);
      at = next;
    }
    const push = text.lastIndexOf("git push -u origin <branch>");
    assert.ok(push > at, "the push must come after pr-conflicts");
  });

  it("AC-3: a conflict goes under Risks and stops nothing, and exit 2 is a skipped check", () => {
    const text = step(7);
    const start = text.indexOf(COMMANDS[0]);
    assert.ok(start >= 0, "step 7 doesn't list the open PRs");
    // From the first command on, so review:verdicts' own exit 2 doesn't count.
    const lines = text.slice(start).split("\n");
    const bullet = (code) =>
      lines.find((line) => new RegExp(`exit ${code}\\b`, "i").test(line)) ?? "";
    assert.match(bullet(1), /push anyway/i);
    assert.match(bullet(1), /Risks/);
    assert.match(bullet(1), /(doesn't|does not) stop `npm run pr:queue`/i);
    assert.match(bullet(2), /skipped check/i);
  });

  it("AC-3: later pushes repeat step 7's checks, and the PR rule names the script", () => {
    for (const number of [11, 13]) {
      assert.match(step(number), /the checks in step 7/, `step ${number}`);
    }
    const rule = readText(".claude/rules/pr.md");
    assert.ok(rule.includes("scripts/pr-conflicts.mjs"));
  });

  it("AC-5: the workflow's triggers, waiting runs, permissions and default-branch checkout; not a required check", () => {
    const { on, concurrency, permissions, jobs } = workflow();
    assert.deepEqual(Object.keys(on), ["pull_request"]);
    assert.deepEqual(on.pull_request.branches, ["master"]);
    assert.deepEqual([...on.pull_request.types].sort(), [
      "closed",
      "opened",
      "ready_for_review",
      "reopened",
      "synchronize",
    ]);
    assert.ok(concurrency.group);
    assert.equal(concurrency.queue, "max");
    assert.notEqual(concurrency["cancel-in-progress"], true);
    const only = { contents: "read", "pull-requests": "write" };
    assert.deepEqual(permissions, only);
    assert.deepEqual(Object.keys(jobs), ["pr-conflicts"]);
    const job = jobs["pr-conflicts"];
    assert.deepEqual(job.permissions ?? only, only);
    assert.equal(job.concurrency, undefined);
    const checkouts = job.steps.filter((s) =>
      s.uses?.startsWith("actions/checkout@"),
    );
    assert.equal(checkouts.length, 1);
    assert.match(checkouts[0].with.ref, /default_branch|^master$/);
    const { rules } = readJson(".github/rulesets/master.json");
    const required = rules.find((r) => r.type === "required_status_checks")
      .parameters.required_status_checks;
    for (const { context } of required)
      assert.ok(![job.name, "pr-conflicts"].includes(context), context);
  });

  it("AC-5: no fork PR is listed, a fork's event skips the comment step, and no npm or npx runs", () => {
    const [, filter] = /--jq '([^']*head\.repo[^']*)'/.exec(step(7));
    assert.ok(findStep().run.includes(filter), `the list lacks: ${filter}`);
    assert.ok(runs(commentStep(), "acme/site"));
    assert.ok(!runs(commentStep(), "eve/site"));
    for (const { run = "" } of steps()) assert.doesNotMatch(run, /\bnp[mx]\b/);
  });

  it('AC-5: the guard finds "--all" in this script, and only gives a notice for an older one', (t) => {
    const guard = guardStep();
    for (const [source, ready] of [
      ['if (arg === "--all") all = true;', true],
      ['if (arg === "--head") head = next;', false],
    ]) {
      const dir = tempDir(t);
      fs.mkdirSync(path.join(dir, "scripts"));
      fs.writeFileSync(path.join(dir, "scripts/pr-conflicts.mjs"), source);
      const output = path.join(dir, "output");
      fs.writeFileSync(output, "");
      const result = shell(guard, dir, { GITHUB_OUTPUT: output });
      assert.equal(result.status, 0, result.stderr);
      const written = fs.readFileSync(output, "utf8");
      assert.equal(/^ready=true$/m.test(written), ready, source);
      assert.equal(result.stdout.includes("::notice::"), !ready, source);
    }
    for (const gated of [findStep(), commentStep()])
      assert.ok(!runs(gated, "acme/site", ""), "runs without --all");
  });

  it("AC-5: the comment step creates, edits and clears only the workflow's own comment", (t) => {
    const other = { id: 7, body: `${MARKER}\nmine`, user: { login: "eve" } };
    const table = (name) =>
      `${MARKER}\n\n| PR | Files |\n| - | - |\n| ${name} | \`a.md\` |`;

    const created = comment(t, [other], { comments: { 1: table("#2") } });
    assert.deepEqual(created.writes, ["POST"]);
    assert.deepEqual(created.comments[0], other);
    assert.equal(created.comments[1].body, table("#2"));

    const edited = comment(t, created.comments, {
      comments: { 1: table("#3") },
    });
    assert.deepEqual(edited.writes, ["PATCH"]);
    assert.deepEqual(edited.comments[0], other);
    assert.equal(edited.comments[1].body, table("#3"));

    for (const [mainConflicts, text] of [
      [[], "No conflicts with other open PRs."],
      [
        ["1"],
        "Not checked against other open PRs, because this one conflicts with `master`.",
      ],
    ]) {
      const cleared = comment(t, edited.comments, { mainConflicts });
      assert.deepEqual(cleared.writes, ["PATCH"], text);
      assert.deepEqual(cleared.comments[0], other);
      const { body } = cleared.comments[1];
      assert.ok(body.startsWith(MARKER) && body.includes(text), body);
      assert.doesNotMatch(body, /a\.md/);
    }

    const never = comment(t, [other], {});
    assert.deepEqual(never.writes, []);
    assert.deepEqual(never.comments, [other]);
  });

  it("AC-7: a ref whose fetch fails once is fetched again after 5 seconds, and checked", (t) => {
    const run = findAndComment(t, 1);
    assert.equal(run.fetches(2).length, 2);
    assert.deepEqual(run.between, [[WAIT]]);
    assert.deepEqual(run.sleeps, [WAIT]);
    assert.equal(run.fetches(1).length, 1);
    assert.equal(run.fetches(3).length, 1);
    assert.deepEqual(run.script, [checkAll(1, 2, 3)]);
    assert.match(run.summary, /^Left out, ref not fetched: none$/m);
  });

  it("AC-7: a ref that fails 3 times is left out, named, and its comment stays", (t) => {
    const run = findAndComment(t, Infinity);
    assert.equal(run.fetches(2).length, 3);
    assert.deepEqual(run.between, [[WAIT], [WAIT]]);
    assert.deepEqual(run.sleeps, [WAIT, WAIT]);
    assert.equal(run.fetches(1).length, 1);
    assert.equal(run.fetches(3).length, 1);
    assert.deepEqual(run.script, [checkAll(1, 3)]);
    assert.match(run.summary, /^Left out, ref not fetched: #2$/m);
    assert.deepEqual(run.comments[2], [run.earlier]);
    for (const n of [1, 3]) {
      assert.deepEqual(
        run.comments[n]?.map((comment) => comment.body),
        [`${MARKER}\n\nconflicts of #${n}`],
        `#${n}`,
      );
    }
  });
});
