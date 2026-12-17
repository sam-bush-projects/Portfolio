const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runHook, toolCall } = require("./hook-run");
const { cleanEnv } = require("../test-support/clean-env.cjs");

// Spec: docs/specs/pre-push-review.md (slice 1: AC-1, AC-2, AC-3, AC-5;
// AC-4 is in hooks.test.js).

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
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.com");
    git("config", "commit.gpgsign", "false");
    git("add", ".");
    commit("-m", "init");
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
});
