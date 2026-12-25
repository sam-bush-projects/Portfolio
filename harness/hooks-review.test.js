const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runHook, toolCall, HOOKS_DIR } = require("./hook-run");
const { cleanEnv } = require("../test-support/clean-env.cjs");

// Spec: docs/specs/pre-push-review.md (slice 1: AC-1, AC-2, AC-3, AC-5;
// slice 2: AC-6, AC-7, AC-8; AC-4 and AC-9 are in hooks.test.js, AC-11 in
// pr-loop.test.js, AC-10 is a live procedure). AC-6 to AC-8 characterize
// behaviour slice 1 already ships, so they pass on first run.

const PASSING = [
  "Spec: docs/specs/x.md   Base: origin/master   Head: abc1234",
  "npm run check: pass",
  "",
  "Blocking:",
  "  - None",
  "Should-fix:",
  "  - a.js:1 — a should-fix finding",
  "Nit:",
  "  - None",
  "",
  "AC → proving test:",
  "  | AC | Test | Status |",
].join("\n");

const BLOCKING = PASSING.replace(
  "  - None\nShould-fix:",
  "  - a.js:3 — wrong value — it breaks AC-1\nShould-fix:",
);
const CHECK_FAILED = PASSING.replace(
  "npm run check: pass",
  "npm run check: fail",
);

describe("pre-push-review", () => {
  let repo;
  let scratch;
  const git = (...args) =>
    spawnSync("git", args, { cwd: repo, env: cleanEnv(), encoding: "utf8" });
  const commit = (...args) =>
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      ...args,
    );

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "review-hook-"));
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), "review-scratch-"));
    fs.writeFileSync(path.join(repo, "a.js"), "one\n");
    git("init", "-q", "-b", "master");
    // As in the real .gitignore: records are not part of the reviewed tree.
    fs.appendFileSync(
      path.join(repo, ".git", "info", "exclude"),
      ".claude/reviews/\n",
    );
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.com");
    git("config", "commit.gpgsign", "false");
    git("add", ".");
    commit("-m", "init");
    git("update-ref", "refs/remotes/origin/master", "HEAD");
    git("switch", "-q", "-c", "feature");
  });

  afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  const opts = () => ({ cwd: repo, projectDir: repo });
  const reviewsDir = () => path.join(repo, ".claude", "reviews");
  const records = () =>
    fs.existsSync(reviewsDir()) ? fs.readdirSync(reviewsDir()) : [];

  function record(report, extra = {}) {
    return runHook(
      "review-record",
      {
        hook_event_name: "SubagentStop",
        session_id: "test",
        cwd: repo,
        agent_type: "reviewer",
        agent_id: "agent-1",
        last_assistant_message: report,
        ...extra,
      },
      opts(),
    );
  }

  function gate(command) {
    return runHook(
      "review-gate",
      toolCall("Bash", { command }, { cwd: repo }),
      opts(),
    );
  }

  const tree = (rev = "feature") =>
    git("rev-parse", `${rev}^{tree}`).stdout.trim();

  function dirty() {
    fs.writeFileSync(path.join(repo, "a.js"), "two\n");
    fs.writeFileSync(path.join(repo, "b.js"), "new\n");
  }

  it("AC-1: review-gate denies a push with no review on record, naming the short tree", () => {
    const r = gate("git push origin feature");
    assert.equal(r.status, 2, r.stdout);
    assert.match(
      r.stderr,
      /^review-gate: denied: no passing in-session review/,
    );
    assert.ok(
      r.stderr.includes(tree().slice(0, 7)),
      `stderr must name the short tree ${tree().slice(0, 7)}: ${r.stderr}`,
    );
  });

  it("AC-2: a passing review records the working tree; the gate allows that content after commit and after a message-only amend", () => {
    dirty();
    const rec = record(PASSING);
    assert.equal(rec.status, 0, rec.stderr);
    assert.equal(rec.stdout.trim(), "", "a pass prints nothing");

    const files = records();
    assert.equal(files.length, 1, `records: ${files}`);
    const data = JSON.parse(
      fs.readFileSync(path.join(reviewsDir(), files[0]), "utf8"),
    );
    assert.equal(files[0], `${data.tree}.json`);
    assert.match(data.tree, /^[0-9a-f]{40,64}$/);
    assert.equal(data.head, git("rev-parse", "HEAD").stdout.trim());
    assert.equal(data.agent_id, "agent-1");
    assert.ok(!Number.isNaN(Date.parse(data.recorded_at)), "recorded_at");

    const before = gate("git push origin feature");
    assert.equal(before.status, 2, "uncommitted content is not pushed yet");
    assert.match(before.stderr, /^review-gate: denied:/);

    git("add", "a.js", "b.js");
    commit("-m", "work");
    assert.equal(tree(), data.tree, "committed tree equals the reviewed tree");
    const after = gate("git push origin feature");
    assert.equal(after.status, 0, after.stderr);

    const amend = commit("--amend", "-m", "new message");
    assert.equal(amend.status, 0, amend.stderr);
    assert.equal(tree(), data.tree);
    const again = gate("git push origin feature");
    assert.equal(again.status, 0, again.stderr);
  });

  it("AC-3: blocking findings, a failed check and no report record nothing", () => {
    dirty();
    const cases = [
      [BLOCKING, "blocking findings"],
      [CHECK_FAILED, "check failed"],
      ["I looked at the diff and it seems fine.", "no report found"],
    ];
    for (const [report, reason] of cases) {
      const r = record(report);
      assert.equal(r.status, 0, `${reason}: ${r.stderr}`);
      const out = JSON.parse(r.stdout);
      assert.match(out.systemMessage, /^review-record: not recorded: /);
      assert.ok(
        out.systemMessage.includes(reason),
        `${out.systemMessage} must name "${reason}"`,
      );
      assert.deepEqual(records(), [], `${reason}: a record was written`);
    }
  });

  it("AC-5: with no report in the last message, the last SubagentHandback in the transcript is read", () => {
    dirty();
    const handback = (message) =>
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            { type: "text", text: "Done." },
            {
              type: "tool_use",
              id: "t1",
              name: "SubagentHandback",
              input: { message },
            },
          ],
        },
      });
    const transcript = path.join(scratch, "agent.jsonl");
    fs.writeFileSync(
      transcript,
      [
        "{this line is damaged",
        handback(CHECK_FAILED),
        JSON.stringify({
          type: "user",
          message: { role: "user", content: "go on" },
        }),
        handback(PASSING),
        "",
      ].join("\n"),
    );

    const r = record("Done. The review is handed back.", {
      agent_transcript_path: transcript,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "", r.stdout);
    const files = records();
    assert.equal(files.length, 1, `records: ${files}`);
    const data = JSON.parse(
      fs.readFileSync(path.join(reviewsDir(), files[0]), "utf8"),
    );
    assert.equal(data.agent_id, "agent-1");
  });

  function gateIn(command, cwd) {
    return runHook("review-gate", toolCall("Bash", { command }, { cwd }), {
      cwd,
      projectDir: repo,
    });
  }

  function reviewHere() {
    const rec = record(PASSING);
    assert.equal(rec.status, 0, rec.stderr);
    assert.equal(records().length, 1, "one record");
  }

  it("AC-6: one more commit after the review makes the gate deny, naming the new tree", () => {
    reviewHere();
    assert.equal(gate("git push origin feature").status, 0);
    fs.writeFileSync(path.join(repo, "a.js"), "changed\n");
    git("add", "a.js");
    commit("-m", "more");
    const r = gate("git push origin feature");
    assert.equal(r.status, 2, r.stdout);
    assert.match(r.stderr, /^review-gate: denied:/);
    assert.ok(
      r.stderr.includes(tree().slice(0, 7)),
      `stderr must name the new short tree ${tree().slice(0, 7)}: ${r.stderr}`,
    );
  });

  // [name, command, reviewed, verdict, stderr pattern for a deny]
  const CASES = [
    ["no refspec pushes HEAD", "git push", true, "allow"],
    ["no refspec, unreviewed HEAD", "git push origin", false, "deny"],
    ["HEAD:x", "git push origin HEAD:x", true, "allow"],
    ["feature:x", "git push origin feature:x", true, "allow"],
    ["-u origin x", "git push -u origin x", true, "allow"],
    ["-u origin x, unreviewed", "git push -u origin x", false, "deny"],
    [
      "git -C <dir> push",
      "git -C {repo} push origin x",
      true,
      "allow",
      undefined,
      "elsewhere",
    ],
    [
      "cd <dir> && git push",
      "cd {repo} && git push origin x",
      true,
      "allow",
      undefined,
      "elsewhere",
    ],
    ["push after &&", "echo hi && git push origin x", true, "allow"],
    [
      "push after &&, unreviewed",
      "echo hi && git push origin x",
      false,
      "deny",
    ],
    ["behind env", "env FOO=1 git push origin x", false, "deny"],
    ["behind VAR=1", "VAR=1 git push origin x", false, "deny"],
    ["quoted git push inside echo", 'echo "git push origin x"', false, "allow"],
    ["delete :x", "git push origin :x", false, "allow"],
    ["--delete x", "git push origin --delete x", false, "allow"],
    ["-d x", "git push origin -d x", false, "allow"],
    ["--all", "git push --all origin", true, "deny", /push one branch/],
    [
      "--branches",
      "git push --branches origin",
      true,
      "deny",
      /push one branch/,
    ],
    ["--mirror", "git push --mirror origin", true, "deny", /push one branch/],
    ["--tags", "git push --tags origin", true, "deny", /push one branch/],
    ["--git-dir", "git --git-dir=.git push origin x", true, "deny"],
    ["a source that doesn't exist", "git push origin nope:x", true, "deny"],
  ];

  for (const [name, command, reviewed, verdict, extra, where] of CASES) {
    it(`AC-7: ${name} → ${verdict}`, () => {
      git("branch", "x");
      if (reviewed) reviewHere();
      const cmd = command.replaceAll("{repo}", repo);
      const r = where === "elsewhere" ? gateIn(cmd, scratch) : gate(cmd);
      if (verdict === "allow") {
        assert.equal(r.status, 0, `${command}: ${r.stderr}`);
      } else {
        assert.equal(r.status, 2, `${command}: ${r.stdout}`);
        // git errors and --git-dir deny as "internal error, blocking"
        assert.match(r.stderr, /^review-gate: /);
        if (extra instanceof RegExp) assert.match(r.stderr, extra);
      }
    });
  }

  // Nested to share the repo and helpers above.
  describe("merge-master-before-push", () => {
    function commitFile(name) {
      fs.writeFileSync(path.join(repo, name), `${name}\n`);
      git("add", name);
      commit("-m", name);
    }

    // feature and origin/master each get a commit the other lacks.
    function fallBehind() {
      commitFile("feature.js");
      git("switch", "-q", "master");
      commitFile("master.js");
      git("update-ref", "refs/remotes/origin/master", "HEAD");
      git("switch", "-q", "feature");
    }

    function assertBehind() {
      const r = gate("git push origin feature");
      assert.equal(r.status, 2, r.stdout);
      assert.match(
        r.stderr,
        /^review-gate: denied: feature is behind origin\/master/,
      );
      assert.ok(
        r.stderr.includes("git merge --no-edit origin/master"),
        r.stderr,
      );
    }

    it("AC-1: a branch behind origin/master is denied, with or without a review on record", () => {
      fallBehind();
      assertBehind();
      reviewHere();
      assertBehind();
    });

    it("AC-2: after merging origin/master the old record is not enough; a review of the merged tree allows the push", () => {
      fallBehind();
      reviewHere();
      const merge = git("merge", "-q", "--no-edit", "origin/master");
      assert.equal(merge.status, 0, merge.stderr);
      const before = gate("git push origin feature");
      assert.equal(before.status, 2, before.stdout);
      assert.match(before.stderr, /no passing in-session review/);
      const rec = record(PASSING);
      assert.equal(rec.status, 0, rec.stderr);
      const after = gate("git push origin feature");
      assert.equal(after.status, 0, after.stderr);
    });

    it("AC-3: a missing origin/master denies a reviewed push and is named", () => {
      reviewHere();
      git("update-ref", "-d", "refs/remotes/origin/master");
      const r = gate("git push origin feature");
      assert.equal(r.status, 2, r.stdout);
      assert.match(r.stderr, /^review-gate: /);
      assert.match(r.stderr, /origin\/master/);
    });

    it("AC-3: deleting a remote branch is allowed while feature is behind", () => {
      fallBehind();
      const r = gate("git push origin --delete feature");
      assert.equal(r.status, 0, r.stderr);
    });
  });

  describe("launcher", () => {
    const launch = (hook, input, env = {}) =>
      spawnSync("/bin/sh", [path.join(HOOKS_DIR, "run.sh"), hook], {
        cwd: repo,
        input: JSON.stringify(input),
        encoding: "utf8",
        env: { ...cleanEnv(), CLAUDE_PROJECT_DIR: repo, ...env },
        timeout: 120_000,
      });
    const push = (command) => toolCall("Bash", { command }, { cwd: repo });

    it("AC-8: PORTFOLIO_REVIEW_GATE=off lets run.sh review-gate allow an unreviewed push; unset denies", () => {
      const input = push("git push origin feature");
      const off = launch("review-gate", input, {
        PORTFOLIO_REVIEW_GATE: "off",
      });
      assert.equal(off.status, 0, off.stderr);
      const delEnv = cleanEnv();
      delete delEnv.PORTFOLIO_REVIEW_GATE;
      const on = spawnSync(
        "/bin/sh",
        [path.join(HOOKS_DIR, "run.sh"), "review-gate"],
        {
          cwd: repo,
          input: JSON.stringify(input),
          encoding: "utf8",
          env: { ...delEnv, CLAUDE_PROJECT_DIR: repo },
          timeout: 120_000,
        },
      );
      assert.equal(on.status, 2, on.stderr);
      assert.match(on.stderr, /^review-gate: denied:/);
    });

    it("AC-8: merge-guard still denies a push to master with the gate unlocked", () => {
      const r = launch("merge-guard", push("git push origin master"), {
        PORTFOLIO_REVIEW_GATE: "off",
      });
      assert.equal(r.status, 2, r.stdout);
    });
  });
});
