// Spec: docs/specs/refactor-step.md
const { after, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const h = require("./helpers");
const { runHook, toolCall } = require("./hook-run");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SCRIPT = path.join(h.repoRoot, "scripts/refactor-check.mjs");

/** Every protected kind: [committed path (changed, deleted), added path]. */
const PROTECTED = [
  ["src/a.test.js", "src/new.test.tsx"],
  ["src/a.spec.ts", "src/new.spec.js"],
  ["backend/test-int/helper.js", "backend/test-int/new.js"],
  ["playwright/fixtures.ts", "playwright/new.ts"],
  ["test-support/guard.cjs", "test-support/fixtures/new one.json"],
  ["docs/specs/x.md", "docs/specs/new.md"],
  ["package.json", "tools/package.json"],
  ["frontend/package.json", "backend/package.json"],
  ["package-lock.json", "frontend/package-lock.json"],
  ["backend/db/seed.sql", "backend/db/new.sql"],
];

const dirs = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});
function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "refactor-check-"));
  dirs.push(dir);
  return dir;
}

/** A temp git repo with a base commit, then uncommitted work of every kind. */
function makeRepo() {
  const dir = tmp();
  const git = (args, env = {}) => {
    const config = "-c user.name=t -c user.email=t@example.invalid";
    const r = spawnSync(
      "git",
      [...config.split(" "), "-c", "commit.gpgsign=false", ...args],
      { cwd: dir, env: { ...cleanEnv(), ...env }, encoding: "utf8" },
    );
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const remove = (file) => fs.rmSync(path.join(dir, file));

  git(["init", "-q"]);
  for (const [file] of PROTECTED) write(file, `${file}\n`);
  write("src/a.js", "a1\na2\na3\n");
  write("src/gone.js", "gone\n");
  git(["add", "-A"]);
  git(["commit", "-q", "--no-verify", "-m", "base"]);
  write("src/staged.js", "staged\n");
  git(["add", "src/staged.js"]);
  write("src/staged.js", "staged\nedited again\n");
  remove("src/gone.js");
  write("src/new dir/un tracked.js", "u1\n");

  /** The hash of the working tree, built here in a throwaway index. */
  const treeNow = () => {
    const env = { GIT_INDEX_FILE: path.join(tmp(), "index") };
    git(["read-tree", "HEAD"], env);
    git(["add", "-A"], env);
    return git(["write-tree"], env);
  };
  const state = () => ({
    status: git(["status", "--porcelain", "-uall"]),
    staged: git(["diff", "--cached"]),
    index: git(["ls-files", "-s"]),
  });
  return { dir, git, write, remove, treeNow, state };
}

function run(cwd, ...args) {
  assert.ok(fs.existsSync(SCRIPT), "scripts/refactor-check.mjs is missing");
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    env: { ...cleanEnv(), GIT_CEILING_DIRECTORIES: os.tmpdir() },
    encoding: "utf8",
  });
}

const start = (cwd) => run(cwd, "--start").stdout.trim();

/** `<tree>` must name exactly `files` as protected and exit 1. */
function assertProtected(repo, tree, files) {
  const r = run(repo.dir, tree);
  assert.deepEqual(
    r.stdout.trimEnd().split("\n").sort(),
    files.map((f) => `refactor-check: protected file changed: ${f}`).sort(),
    r.stderr,
  );
  assert.equal(r.status, 1);
}

describe("refactor-step", () => {
  it("AC-6: --start prints the tree hash and leaves git alone; <tree> counts a source edit", () => {
    const repo = makeRepo();
    const before = repo.state();

    const started = run(repo.dir, "--start");
    assert.equal(started.status, 0, started.stderr);
    assert.equal(started.stdout, `${repo.treeNow()}\n`);
    assert.deepEqual(repo.state(), before);

    repo.write("src/a.js", "a1\nnew 1\nnew 2\nnew 3\n");
    const r = run(repo.dir, started.stdout.trim());
    assert.equal(r.stdout, "refactor-check: 1 files changed, +3 -2\n");
    assert.equal(r.status, 0);
  });

  for (const op of ["changing", "adding", "deleting"]) {
    it(`AC-7: ${op} a file of each protected kind names each one and exits 1`, () => {
      const repo = makeRepo();
      const tree = start(repo.dir);
      const files = PROTECTED.map((row) => row[op === "adding" ? 1 : 0]);
      for (const file of files) {
        if (op === "deleting") repo.remove(file);
        else repo.write(file, "after start\n");
      }
      repo.write("src/a.js", "a source edit too\n");
      assertProtected(repo, tree, files);
    });
  }

  it("AC-7: moving a test file into the source names the test file", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    const from = path.join(repo.dir, "src/a.test.js");
    fs.renameSync(from, path.join(repo.dir, "src/moved.js"));
    assertProtected(repo, tree, ["src/a.test.js"]);
  });

  it("AC-7: a bad hash, wrong arguments or no git repo exit 2 with one line", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    const before = { ...repo.state(), tree: repo.treeNow() };
    const outside = tmp();
    const cases = [
      [repo.dir, "0123456789".repeat(4)],
      [repo.dir, repo.git(["rev-parse", "HEAD"])],
      [repo.dir, tree.slice(0, 12)],
      [repo.dir],
      [repo.dir, tree, "extra"],
      [repo.dir, "--start", "extra"],
      [repo.dir, "--nope"],
      [outside, "--start"],
      [outside, tree],
    ];
    for (const [cwd, ...args] of cases) {
      const r = run(cwd, ...args);
      const label = `${args.join(" ")}: ${r.stderr}`;
      assert.equal(r.status, 2, label);
      assert.equal(r.stdout, "", label);
      assert.match(r.stderr, /^refactor-check: [^\n]+\n$/, label);
    }
    assert.deepEqual({ ...repo.state(), tree: repo.treeNow() }, before);
  });

  it("AC-7: agent-scope denies the refactorer the same paths", () => {
    for (const file of PROTECTED.flat()) {
      const by = { agent_type: "refactorer" };
      const call = toolCall("Edit", { file_path: file }, by);
      assert.equal(runHook("agent-scope", call).status, 2, file);
    }
  });
});
