const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot, readText } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");
const e = require("../test-support/fixtures/pr-queue/edits.js");
const { both } = e;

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
  return { ...result, calls, writes, detail };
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

// The exact write attempts in order: `graphql`, or the other call's words, sorted.
function assertAttempts(r, ...attempts) {
  const made = r.writes.map((line) => {
    const words = JSON.parse(line);
    return words.includes("graphql")
      ? "graphql"
      : words.slice(1).sort().join(" ");
  });
  assert.deepEqual(made, attempts, r.detail);
}
const put = (method = "squash") =>
  ["-X", "PUT", e.CCR, "-f", `merge_method=${method}`].sort().join(" ");
const allLines = (r) => `${r.stdout}${r.stderr}`.split("\n").filter(Boolean);
const ALREADY = "pr-queue: #7 is already queued or set to queue\n";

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

  for (const method of ["SQUASH", "REBASE"])
    it(`AC-4: GraphQL refused, queues by ccr/auto_merge (${method})`, () => {
      const r = run(both(e.cloud(), e.mergeMethod(method)));
      assert.equal(r.status, 0, r.detail);
      const line = `pr-queue: queued #7 at ${e.sha.slice(0, 7)}\n`;
      assert.equal(r.stdout, line, r.detail);
      assertAttempts(r, "graphql", put(method.toLowerCase()));
    });

  const moved = "Head branch was modified.";
  for (const [name, edit, read, ...attempts] of [
    ["GraphQL is refused", e.cloud(), 2, "graphql"],
    ["GraphQL rejects the head", e.graphqlError(moved), 2, "graphql"],
    ["GraphQL rejects it, exit 0", e.graphqlError(moved, 0), 2, "graphql"],
    ["the PUT fails", e.putFails("Server Error", 500), 3, "graphql", put()],
  ])
    it(`AC-4: exits 1 when the head commit changed and ${name}`, () => {
      const r = run(both(edit, e.headMoves(read)));
      assert.equal(r.status, 1, r.detail);
      const line = "pr-queue: not queued: head commit changed while checking";
      assert.deepEqual(allLines(r), [line], r.detail);
      assertAttempts(r, ...attempts);
    });

  const other = "Not allowed here";
  const queued = "Pull request is already in the merge queue";
  for (const [ac, name, edit, error, ...attempts] of [
    ["AC-4", "a GraphQL error", e.graphqlError(other), other, "graphql"],
    ["AC-4", "one with exit 0", e.graphqlError(other, 0), other, "graphql"],
    ["AC-4", "a 502", e.graphqlFails("gh: (HTTP 502)"), "502", "graphql"],
    [
      "AC-5",
      "a failed PUT",
      e.putFails("Server Error", 500),
      "500",
      "graphql",
      put(),
    ],
    [
      "AC-5",
      "a non-JSON answer",
      e.graphqlFails("", "<html>", 0),
      "",
      "graphql",
    ],
    [
      "AC-5",
      "a failed read before the PUT",
      both(e.cloud(), e.readFails(2)),
      "",
      "graphql",
    ],
    [
      "AC-5",
      "a failed second read",
      both(e.graphqlError(other), e.readFails(2)),
      other,
      "graphql",
    ],
    [
      "AC-5",
      "a failed read after the PUT",
      both(e.putFails("Server Error", 500), e.readFails(3)),
      "500",
      "graphql",
      put(),
    ],
  ])
    it(`${ac}: exits 2 and says to check the PR page on ${name}`, () => {
      const r = run(edit);
      assert.equal(r.status, 2, r.detail);
      assert.equal(r.stdout, "", r.detail);
      assert.match(r.stderr, /^pr-queue: .*PR page.*\n$/, r.detail);
      assert.ok(r.stderr.includes(error), r.detail);
      assertAttempts(r, ...attempts);
    });

  for (const [name, edit, ...attempts] of [
    ["auto-merge is on", e.autoMergeOn],
    ["GraphQL says it is queued", e.graphqlError(queued), "graphql"],
    ["GraphQL says so with exit 0", e.graphqlError(queued, 0), "graphql"],
    ["the PUT says it is queued", e.putFails(queued, 422), "graphql", put()],
  ])
    it(`AC-5: exits 0 with the already line when ${name}`, () => {
      const r = run(edit);
      assert.equal(r.status, 0, r.detail);
      assert.equal(r.stdout, ALREADY, r.detail);
      assertAttempts(r, ...attempts);
    });

  it("AC-5: auto-merge on and not ready: a human must turn it off", () => {
    const r = run(both(e.autoMergeOn, e.pr({ draft: true })));
    assert.equal(r.status, 1, r.detail);
    const lines = [
      "pr-queue: not queued: the PR is a draft",
      "pr-queue: auto-merge is already on for #7, so GitHub may still queue it: a human must turn it off",
    ];
    assert.deepEqual(allLines(r), lines, r.detail);
    assertAttempts(r);
  });

  it("AC-5: exits 2 with no write on unknown mergeability, auto-merge on", () => {
    const r = run(both(e.autoMergeOn, e.pr({ mergeable: null })));
    assert.equal(r.status, 2, r.detail);
    assert.match(r.stderr, /^pr-queue: .+\n$/, r.detail);
    assertAttempts(r);
  });

  for (const args of ["", "0", "abc", "7 8", "7 --repo", "7 --repo x"])
    it(`AC-5: exits 2 without calling gh on the arguments "${args}"`, () => {
      const r = run(undefined, args.split(" ").filter(Boolean));
      assert.equal(r.status, 2, r.detail);
      assert.match(r.stderr, /^pr-queue: .+\n$/, r.detail);
      assert.deepEqual(r.calls, [], r.detail);
    });

  it("AC-5: exits 2 with one line naming --repo when there is no origin", () => {
    git("remote", "remove", "origin");
    try {
      const r = run();
      assert.equal(r.status, 2, r.detail);
      assert.match(r.stderr, /^pr-queue: .*--repo.*\n$/, r.detail);
      assert.deepEqual(r.calls, [], r.detail);
    } finally {
      git("remote", "add", "origin", "https://github.com/o/r.git");
    }
  });
});
