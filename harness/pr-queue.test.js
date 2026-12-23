const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot, readText } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");
const e = require("../test-support/fixtures/pr-queue/edits.js");

const gh = path.join(repoRoot, "test-support/fixtures/pr-queue/gh.js");
let dir;
const git = (...args) => spawnSync("git", args, { cwd: dir, env: cleanEnv() });

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-queue-"));
  const scripts = path.join(repoRoot, "scripts");
  fs.cpSync(scripts, path.join(dir, "scripts"), { recursive: true });
  const stub = `#!/bin/sh\nexec '${process.execPath}' '${gh}' "$@"\n`;
  fs.writeFileSync(path.join(dir, "gh"), stub, { mode: 0o755 });
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/o/r.git");
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function run(edit = () => {}, args = ["7"], origin = "o/r") {
  const data = structuredClone(e.ready);
  edit(data);
  const [json, log] = ["data.json", "log"].map((name) => path.join(dir, name));
  fs.writeFileSync(json, JSON.stringify(data));
  fs.writeFileSync(log, "");
  git("remote", "set-url", "origin", `https://github.com/${origin}.git`);
  const env = {
    ...cleanEnv(),
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    PR_QUEUE_FIXTURE: json,
    PR_QUEUE_LOG: log,
  };
  const argv = ["scripts/pr-queue.mjs", ...args];
  const options = { cwd: dir, env, encoding: "utf8" };
  const result = spawnSync(process.execPath, argv, options);
  const calls = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  // A write: anything but `gh api`, GraphQL, a non-GET method, or fields with no method (gh then POSTs).
  const writes = calls.filter((line) => {
    const words = JSON.parse(line);
    const method = /"(?:-X|--method)(?:","|=)?(\w+)"/.exec(line)?.[1];
    const body = words.some((a) =>
      /^(-f|-F|--field|--raw-field|--input)/.test(a),
    );
    if (words[0] !== "api" || words.includes("graphql")) return true;
    return method ? method !== "GET" : body;
  });
  const detail = `status ${result.status}\n${result.stdout}${result.stderr}${calls.join("\n")}`;
  return { ...result, writes, detail };
}

function assertQueued(r) {
  assert.equal(r.status, 0, r.detail);
  const line = `pr-queue: queued #7 at ${e.sha.slice(0, 7)}\n`;
  assert.equal(r.stdout, line, r.detail);
  assert.equal(r.writes.length, 1, r.detail);
  const parts = ["graphql", "enablePullRequestAutoMerge", "expectedHeadOid"];
  for (const part of [...parts, "PR_node7", e.sha])
    assert.ok(r.writes[0].includes(part), `${part}\n${r.detail}`);
}

// Exit 1 with one `not queued` line per reason, and no write.
function assertRefused(r, reasons) {
  assert.equal(r.status, 1, r.detail);
  const lines = `${r.stdout}${r.stderr}`.split("\n").filter(Boolean);
  assert.equal(lines.length, reasons.length, r.detail);
  for (const l of lines) assert.match(l, /^pr-queue: not queued: /, r.detail);
  for (const reason of reasons) assert.match(lines.join("\n"), reason);
  assert.deepEqual(r.writes, [], r.detail);
}

const { check, runs, runPages, without, otherApp, fullPage, status } = e;
const c = e.cancelledRuns;

describe("agent-queue", () => {
  for (const [from, args, origin] of [
    ["--repo", ["7", "--repo", "o/r"], "other/elsewhere"],
    ["the origin remote", ["7"], "o/r"],
  ])
    it(`AC-1: queues a ready PR, repository from ${from}`, () => {
      assertQueued(run(undefined, args, origin));
      const { scripts } = JSON.parse(readText("package.json"));
      assert.equal(scripts["pr:queue"], "node scripts/pr-queue.mjs");
    });

  for (const [name, edit, ...reasons] of [
    ["closed", e.pr({ state: "closed", mergeable: null }), /closed|not open/i],
    ["a draft", e.pr({ draft: true }), /draft/i],
    ["from a fork", e.fromFork, /fork/i],
    ["from a deleted fork", e.fromDeletedFork, /fork/i],
    ["for another branch", e.otherBase, /default branch|base|targets/i],
    ["conflicting", e.pr({ mergeable: false }), /conflict/i],
    ["without a merge queue", e.noQueue, /merge[ _]queue/i],
    ["short of a required approval", e.approvalRequired, /approv/i],
    [
      "a draft, conflicting",
      e.pr({ draft: true, mergeable: false }),
      /draft/i,
      /conflict/i,
    ],
  ])
    it(`AC-2: refuses a PR that is ${name}`, () =>
      assertRefused(run(edit), reasons));

  const page2 = runPages(fullPage(), [check(2, "failure")]);
  for (const [name, edit, named] of [
    ["a running check", runs(check(2, null)), /lint/],
    ["a failed check that is not required", runs(check(2, "failure")), /lint/],
    ["a pending commit status", status("pending", "deploy"), /deploy/],
    ["a failed commit status", status("failure", "deploy"), /deploy/],
    ["an errored commit status", status("error", "deploy"), /deploy/],
    ["a cancelled run, not replaced", c.alone, /lint/],
    ["a run cancelled after a pass", c.afterPass, /lint/],
    ["a cancelled run, another app passed", c.otherAppPassed, /lint/],
    ["a missing required check", runPages(without("e2e")), /e2e/],
    ["a required check from another app", otherApp("e2e"), /e2e/],
    ["a missing build", runPages(without("build")), /build/],
    ["build from another app", otherApp("build"), /build/],
    ["a commit status posing as build", e.statusAsBuild, /build/],
    ["a failed check on page 2", page2, /lint/],
  ])
    it(`AC-3: refuses on ${name}`, () => assertRefused(run(edit), [named]));

  for (const [name, edit] of [
    [
      "neutral and skipped runs",
      runs(check(2, "neutral"), check(3, "skipped")),
    ],
    ["a cancelled run replaced", c.replaced],
    ["a required check on page 2", e.e2eOnPage2],
  ])
    it(`AC-3: queues with ${name}`, () => assertQueued(run(edit)));

  for (const [name, edit] of [
    ...[e.PR, e.RULES, e.RUNS, e.STATUS].map((api) => [
      `a gh error on ${api}`,
      e.ghError(api),
    ]),
    ["unknown mergeability", e.pr({ mergeable: null })],
  ])
    it(`AC-3: exits 2 with no write on ${name}`, () => {
      const r = run(edit);
      assert.equal(r.status, 2, r.detail);
      assert.equal(r.stdout, "", r.detail);
      assert.match(r.stderr, /^pr-queue: .+\n$/, r.detail);
      assert.deepEqual(r.writes, [], r.detail);
    });
});
