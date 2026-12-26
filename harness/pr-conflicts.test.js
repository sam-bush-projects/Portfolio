const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SCRIPT = path.join(repoRoot, "scripts/pr-conflicts.mjs");
const README = "docs/specs/README.md";
const CONFLICT = `pr-conflicts: HEAD conflicts with pr/1 in ${README}\n`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-conflicts-"));
after(() => fs.rmSync(dir, { recursive: true }));

const git = (...args) =>
  execFileSync("git", args, {
    cwd: dir,
    env: cleanEnv(),
    encoding: "utf8",
  }).trim();

function commit(file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), `${text}\n`);
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", text);
}

// pr/1 edits head's line, pr/2 another file, pr/3 conflicts with origin/master.
git("init", "-q", "-b", "master");
git("config", "user.name", "T");
git("config", "user.email", "t@example.invalid");
git("config", "commit.gpgsign", "false");
commit(README, "base");
git("branch", "merged");
commit("main.md", "master");
git("update-ref", "refs/remotes/origin/master", "HEAD");
for (const [branch, file] of [
  ["pr/1", README],
  ["pr/2", "other.md"],
  ["pr/3", "main.md"],
  ["head", README],
]) {
  git("checkout", "-q", "-b", branch, "merged");
  commit(file, branch);
}
git("update-ref", "refs/remotes/origin/pr/7", "pr/1");

function run(...args) {
  assert.ok(fs.existsSync(SCRIPT), "scripts/pr-conflicts.mjs is missing");
  const options = { cwd: dir, env: cleanEnv(), encoding: "utf8" };
  return spawnSync(process.execPath, [SCRIPT, ...args], options);
}

function assertRun(args, status, stdout) {
  const result = run(...args);
  assert.equal(result.status, status, `${args.join(" ")}: ${result.stderr}`);
  assert.equal(result.stdout, stdout, args.join(" "));
}

describe("cross-pr-conflicts", () => {
  it("AC-1: names the PR and file that conflict, exits 1 and changes nothing; a clean PR exits 0", () => {
    const state = () => [git("status", "--porcelain"), git("for-each-ref")];
    const before = state();
    assertRun(
      ["--head", "head", "pr/1", "pr/2"],
      1,
      `${CONFLICT}pr-conflicts: conflicts with 1 of 2 open PRs\n`,
    );
    assert.deepEqual(state(), before);
    assertRun(
      ["--head", "head", "pr/2"],
      0,
      "pr-conflicts: no conflicts (open PRs checked: 1)\n",
    );
  });

  it("AC-2: a contained ref, one that conflicts with origin/master and a repeat are not counted", () => {
    assertRun(
      ["--head", "head", "merged", "pr/3", "pr/1", "pr/1", "pr/2"],
      1,
      "pr-conflicts: pr/3 conflicts with origin/master (GitHub shows it), skipped\n" +
        `${CONFLICT}pr-conflicts: conflicts with 1 of 2 open PRs\n`,
    );
  });

  it("AC-2: a PR ref is shown as #7 against the default HEAD, and no refs exits 0", () => {
    for (const ref of ["refs/remotes/origin/pr/7", "origin/pr/7"]) {
      assertRun(
        [ref],
        1,
        `pr-conflicts: HEAD conflicts with #7 in ${README}\n` +
          "pr-conflicts: conflicts with 1 of 1 open PRs\n",
      );
    }
    assertRun([], 0, "pr-conflicts: no open PRs to check\n");
  });

  it("AC-2: an unknown ref or option exits 2 with one stderr line and no stdout", () => {
    for (const args of [["pr/1", "nope"], ["--bogus"]]) {
      const result = run("--head", "head", ...args);
      assert.equal(result.status, 2, `${args}: ${result.stderr}`);
      assert.equal(result.stdout, "", `${args}`);
      assert.match(result.stderr, /^pr-conflicts: [^\n]+\n$/, `${args}`);
    }
  });
});
