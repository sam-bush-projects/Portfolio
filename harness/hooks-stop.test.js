const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runHook } = require("./hook-run");
const { cleanEnv } = require("../test-support/clean-env.cjs");

// A throwaway repo whose `npm run check` passes or fails on demand and
// records each run in a marker file outside the repo.
const CHECK_JS = `
const fs = require("node:fs");
fs.appendFileSync(process.env.STOP_CHECK_MARKER, "ran\\n");
if (process.env.STOP_CHECK_FAIL === "1") {
  console.log("▶ format");
  console.log("✔ format (0.1s)");
  console.log("▶ lint");
  console.error("src/x.js:1:1 error no-undef");
  console.error('✖ check failed at step "lint"');
  process.exit(1);
}
console.log("✔ check passed in 0.1s");
`;

describe("hooks", () => {
  let repo;
  let marker;
  const git = (...args) =>
    spawnSync("git", args, { cwd: repo, env: cleanEnv(), encoding: "utf8" });

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "stop-check-"));
    marker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "marker-")), "m");
    fs.writeFileSync(
      path.join(repo, "package.json"),
      JSON.stringify({
        name: "t",
        private: true,
        scripts: { check: "node check.js" },
      }),
    );
    fs.writeFileSync(path.join(repo, "check.js"), CHECK_JS);
    git("init", "-q", "-b", "master");
    git("add", ".");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "-m",
      "init",
    );
  });

  afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(path.dirname(marker), { recursive: true, force: true });
  });

  function stop({ fail = false, active = false } = {}) {
    return runHook(
      "stop-check",
      {
        hook_event_name: "Stop",
        session_id: "test",
        cwd: repo,
        stop_hook_active: active,
      },
      {
        cwd: repo,
        projectDir: repo,
        env: { STOP_CHECK_MARKER: marker, STOP_CHECK_FAIL: fail ? "1" : "0" },
      },
    );
  }
  const ran = () => fs.existsSync(marker);
  const dirty = () => fs.writeFileSync(path.join(repo, "new.txt"), "x\n");

  it("AC-8: stop-check allows a clean tree without running the check", () => {
    const { status, stdout, stderr } = stop({ fail: true });
    assert.equal(status, 0, stderr);
    assert.equal(stdout.trim(), "");
    assert.equal(ran(), false, "the check ran on a clean tree");
  });

  it("AC-8: stop-check allows a dirty tree whose check passes", () => {
    dirty();
    const { status, stdout, stderr } = stop();
    assert.equal(status, 0, stderr);
    assert.equal(ran(), true);
    assert.doesNotMatch(stdout, /"decision"\s*:\s*"block"/);
  });

  it("AC-8: stop-check blocks once when the check fails, naming the step", () => {
    dirty();
    const { status, stdout, stderr } = stop({ fail: true });
    assert.equal(status, 0, stderr);
    const out = JSON.parse(stdout);
    assert.equal(out.decision, "block");
    assert.match(
      out.reason,
      /^stop-check: npm run check failed at step "lint"/,
    );
    assert.match(out.reason, /no-undef/);
  });

  it("AC-8: stop-check allows the second stop with a warning", () => {
    dirty();
    const { status, stdout, stderr } = stop({ fail: true, active: true });
    assert.equal(status, 0, stderr);
    const out = JSON.parse(stdout);
    assert.equal(out.decision, undefined);
    assert.match(
      out.systemMessage,
      /^stop-check: ending with npm run check still failing at step "lint"/,
    );
  });
});
