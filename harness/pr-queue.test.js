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

const DEPLOY =
  "pr-queue: merging deploys master to the live site: https://github.com/o/r/actions/workflows/images.yml\n";
const QUEUED = `pr-queue: queued #7 at ${e.sha.slice(0, 7)}\n${DEPLOY}`;

function assertQueued(r) {
  assert.equal(r.status, 0, r.detail);
  assert.equal(r.stdout, QUEUED, r.detail);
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
const ALREADY = `pr-queue: #7 is already queued or set to queue\n${DEPLOY}`;
const LIVE = "pr-queue: not queued: merging changes the live site (";
const liveCommand = (tail = "") =>
  `): if the human agreed to that, run npm run pr:queue -- 7 --live${tail}`;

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
      assert.equal(r.stdout, QUEUED, r.detail);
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

  const added = "added_to_merge_queue";
  const removed = "removed_from_merge_queue";
  const labels = Array(99).fill("labeled");
  for (const [name, edit] of [
    ["the last queue event added it", e.events([removed, added, "labeled"])],
    ["it was added on page 2", e.events([removed, ...labels], [added])],
  ])
    it(`AC-5: exits 0 with the already line, no write, when ${name}`, () => {
      const r = run(edit);
      assert.equal(r.status, 0, r.detail);
      assert.equal(r.stdout, ALREADY, r.detail);
      assertAttempts(r);
    });

  for (const [name, edit] of [
    ["removed after it was added", e.events([added, removed])],
    ["removed on page 2", e.events([added, ...labels], [removed])],
  ])
    it(`AC-5: queues again when ${name}`, () => assertQueued(run(edit)));

  it("AC-5: in the queue and not ready: a human must take it out", () => {
    const r = run(both(e.events([added]), e.pr({ draft: true })));
    assert.equal(r.status, 1, r.detail);
    const lines = [
      "pr-queue: not queued: the PR is a draft",
      "pr-queue: #7 is already in the merge queue, so it may still merge: a human must take it out",
    ];
    assert.deepEqual(allLines(r), lines, r.detail);
    assertAttempts(r);
  });

  const app = "frontend/src/App.tsx";
  const renamed = {
    filename: "docs/backend.yaml",
    previous_filename: "k8s/backend.yaml",
    status: "renamed",
  };
  const docs = Array.from({ length: 100 }, (_, i) => `docs/${i}.md`);
  for (const [name, edit, ...named] of [
    ["touches the frontend", e.files("docs/a.md", app), app],
    ["renames a file out of k8s/", e.files(renamed), "k8s/backend.yaml"],
    ["touches the Images workflow", e.files(".github/workflows/images.yml")],
    ["touches package.json", e.files("package.json")],
    ["adds Markdown below the root", e.files("frontend/public/notes.md")],
    ["adds a new kind of file", e.files("infra/main.tf")],
    ["touches a live file on page 2", e.files(...docs, app), app],
    ["has a file list cut short", e.pr({ changed_files: 3001 })],
    ["follows a failed deploy", e.deploys("failure", "success"), e.runUrl(900)],
    [
      "follows a cancelled run after a failed one",
      e.deploys("cancelled", "failure", "success"),
      e.runUrl(899),
    ],
    ["has no deploy before it", e.deploys()],
    ["has only cancelled deploys", e.deploys("cancelled")],
    [
      "has a live file and a failed deploy",
      both(e.files(app), e.deploys("failure")),
      app,
      e.runUrl(900),
    ],
  ])
    it(`AC-6: refuses without --live a PR that ${name}`, () => {
      const r = run(edit);
      assertRefused(r, [/live site/]);
      const [line] = allLines(r);
      assert.ok(line.startsWith(LIVE), r.detail);
      assert.ok(line.endsWith(liveCommand()), r.detail);
      for (const text of named) assert.ok(line.includes(text), r.detail);
    });

  it("AC-6: the refusal line is exact, and keeps --repo", () => {
    for (const [args, tail] of [
      [["7"], ""],
      [["7", "--repo", "o/r"], " --repo o/r"],
    ]) {
      const r = run(e.files(app), args);
      const line = `${LIVE}${app}${liveCommand(tail)}`;
      assert.deepEqual(allLines(r), [line], r.detail);
    }
  });

  it("AC-6: names at most 10 paths, then the number left", () => {
    const many = Array.from({ length: 12 }, (_, i) => `frontend/src/f${i}.ts`);
    const r = run(e.files(...many));
    assertRefused(r, [/\+2 more/]);
    assert.equal(r.stdout.match(/frontend\/src\/f\d+\.ts/g).length, 10);
  });

  it("AC-6: a live change is one reason among the others", () => {
    const edit = both(e.files(app), e.pr({ draft: true }));
    assertRefused(run(edit), [/draft/, /live site/]);
    assertRefused(run(edit, ["7", "--live"]), [/draft/]);
  });

  for (const [name, edit, args] of [
    ["a frontend change", e.files(app), ["7", "--live"]],
    ["a failed deploy", e.deploys("failure"), ["7", "--live"]],
    ["--repo after --live", e.files(app), ["7", "--live", "--repo", "o/r"]],
    ["--live after --repo", e.files(app), ["7", "--repo", "o/r", "--live"]],
  ])
    it(`AC-6: queues with --live: ${name}`, () =>
      assertQueued(run(edit, args)));

  const notLive = [
    ...["docs/a.md", "harness/a.test.js", "scripts/a.mjs", "playwright/a.ts"],
    ...["test-support/a.js", ".claude/hooks/a.cjs", ".githooks/pre-commit"],
    ...[".github/workflows/check.yml", "README.md"],
    ...["frontend/AGENTS.md", "backend/AGENTS.md"],
  ];
  for (const [name, edit] of [
    ["only paths that are not live", e.files(...notLive)],
    ["a cancelled run after a good deploy", e.deploys("cancelled", "success")],
  ])
    it(`AC-6: queues without --live: ${name}`, () => assertQueued(run(edit)));

  it("AC-6: reads finished push runs of the default branch", () => {
    const r = run();
    const call = r.calls.find((line) => line.includes("images.yml/runs"));
    for (const part of ["branch=master", "event=push", "status=completed"])
      assert.ok(call?.includes(part), `${part}\n${r.detail}`);
  });

  for (const api of [e.FILES, e.DEPLOYS, e.EVENTS])
    it(`AC-6: exits 2 with no write on a gh error on ${api}`, () => {
      const r = run(e.ghError(api));
      assert.equal(r.status, 2, r.detail);
      assert.match(r.stderr, /^pr-queue: .+\n$/, r.detail);
      assert.deepEqual(r.writes, [], r.detail);
    });
});

describe("review-verdicts", () => {
  const red = check(2, "failure");
  const failed = /"lint" finished as failure/;

  for (const [name, edit] of [
    ["a red run, then a success", runs(check(3, "success"), red)],
    [
      "a red run, a success, then a skipped run",
      runs(check(4, "skipped"), check(3, "success"), red),
    ],
    [
      "a cancelled run, then a skipped run",
      runs(check(3, "skipped"), check(2, "cancelled")),
    ],
  ])
    it(`AC-9: queues with ${name}`, () => assertQueued(run(edit)));

  for (const [name, edit, ...reasons] of [
    ["is skipped", runs(check(3, "skipped"), red), failed],
    ["is neutral", runs(check(3, "neutral"), red), failed],
    ["is red", runs(check(3, "failure"), red), failed, failed],
    [
      "has not finished",
      runs(check(3, null), red),
      failed,
      /"lint" has not finished/,
    ],
    ["is from another app", runs(check(3, "success", "lint", 9), red), failed],
    ["is another check", runs(check(3, "success", "docs"), red), failed],
    [
      "is red, after a success",
      runs(check(3, "failure"), check(2, "success")),
      failed,
    ],
  ])
    it(`AC-9: refuses when the newer run ${name}`, () =>
      assertRefused(run(edit), reasons));

  const name = "review-verdicts";
  const only = (...list) => runPages([...without(name), ...list]);
  const skipped = (id) => check(id, "skipped", name);
  const dependabot = e.pr({ user: { login: "dependabot[bot]", type: "Bot" } });

  for (const [what, edit] of [
    ["has no run", only()],
    ["has only skipped runs", only(skipped(5), skipped(6))],
    [
      "has a cancelled run, then a skipped one",
      only(check(5, "cancelled", name), skipped(6)),
    ],
    ["has a success from another app only", otherApp(name)],
  ])
    it(`AC-15: refuses when the head commit ${what}`, () => {
      const r = run(edit);
      assertRefused(r, [/review-verdicts/]);
      assert.match(r.stdout, /\bedit(ing)? the (PR )?description/i, r.detail);
    });

  for (const [what, edit] of [
    ["a success from GitHub Actions", only(check(5, "success", name))],
    ["a success, then a skipped run", runs(skipped(105))],
    ["no run on a Dependabot PR", both(dependabot, only())],
    ["a skipped run on a Dependabot PR", both(dependabot, only(skipped(5)))],
  ])
    it(`AC-15: queues with ${what}`, () => assertQueued(run(edit)));
});
