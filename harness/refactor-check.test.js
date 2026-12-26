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
  const read = (file) => fs.readFileSync(path.join(dir, file), "utf8");
  const has = (file) => fs.existsSync(path.join(dir, file));
  const remove = (file) => fs.rmSync(path.join(dir, file), { recursive: true });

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
  /** Deletes the loose object of `file` in `tree`, so git can't write it back. */
  const loseBlob = (tree, file) => {
    const blob = git(["rev-parse", `${tree}:${file}`]);
    remove(`.git/objects/${blob.slice(0, 2)}/${blob.slice(2)}`);
  };
  return { dir, git, write, read, has, remove, loseBlob, treeNow, state };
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

/** `--undo` must have restored `count` files (any number when left out). */
function assertRestored(r, count = "\\d+") {
  assert.equal(r.stderr, "");
  assert.match(
    r.stdout,
    new RegExp(`^refactor-check: restored ${count} files\n$`),
  );
  assert.equal(r.status, 0);
}

/** Exit 2 with one line that names `file` and why it could not be restored. */
function assertNotRestored(r, file, reason = ".+") {
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stdout, "");
  const named = `${file.replaceAll(".", "\\.")} \\(${reason}\\)`;
  assert.match(
    r.stderr,
    new RegExp(`^refactor-check: could not restore [^\n]*${named}[^\n]*\n$`),
  );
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

  it("AC-9: --undo puts the files back to the snapshot and keeps earlier, staged and ignored work", () => {
    const repo = makeRepo();
    repo.write(".gitignore", "ignored/\n");
    repo.write("ignored/kept.txt", "kept\n");
    const tree = start(repo.dir);
    const before = repo.state();

    repo.write("src/a.js", "refactored\n");
    repo.remove("src/a.test.js");
    repo.remove("src/new dir/un tracked.js");
    repo.write("src/helper.js", "helper\n");
    repo.write("src/brand new/in er/helper.js", "helper\n");
    repo.write("ignored/later.txt", "later\n");
    assertRestored(run(path.join(repo.dir, "src"), "--undo", tree), 5);

    assert.equal(start(repo.dir), tree);
    assert.equal(repo.read("src/new dir/un tracked.js"), "u1\n");
    assert.equal(repo.read("ignored/later.txt"), "later\n");
    assert.equal(repo.has("src/gone.js"), false);
    assert.equal(repo.has("src/brand new"), false, "emptied folders go");
    assert.deepEqual(repo.state(), before);
  });

  it("AC-9: --undo restores a file that a folder of the same name replaced", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.remove("src/a.js");
    repo.write("src/a.js/index.js", "split up\n");
    assertRestored(run(repo.dir, "--undo", tree));
    assert.equal(start(repo.dir), tree);
  });

  for (const [how, rules, atStart, later] of [
    ["emptied", ".gitignore", "ignored/\n", ""],
    ["deleted", ".gitignore", "ignored/\n", null],
    ["added to un-ignore it", "ignored/.gitignore", null, "!kept.txt\n"],
  ]) {
    it(`AC-9: a .gitignore ${how} after --start gets no ignored file deleted`, () => {
      const repo = makeRepo();
      // Added case: the parent rule ignores files, not the folder, so a child can undo it.
      if (atStart === null) repo.write(".gitignore", "ignored/*.txt\n");
      else repo.write(rules, atStart);
      repo.write("ignored/kept.txt", "kept\n");
      const tree = start(repo.dir);
      if (later === null) repo.remove(rules);
      else repo.write(rules, later);
      assertRestored(run(repo.dir, "--undo", tree), 1);
      assert.equal(repo.read("ignored/kept.txt"), "kept\n");
      assert.equal(start(repo.dir), tree);
    });
  }

  it("AC-9: a file that can't be restored exits 2, is named, and nothing is removed", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write("src/a.js", "refactored\n");
    repo.write("src/added.js", "added\n");
    repo.loseBlob(tree, "src/a.js");
    assertNotRestored(run(repo.dir, "--undo", tree), "src/a.js");
    assert.equal(repo.read("src/added.js"), "added\n");
  });

  it("AC-9: an ignored file in the way is kept, and the line says so", () => {
    const repo = makeRepo();
    repo.write(".gitignore", "*.log\n");
    const tree = start(repo.dir);
    repo.remove("src/a.js");
    repo.write("src/a.js/kept.log", "kept\n");
    const r = run(repo.dir, "--undo", tree);
    assertNotRestored(r, "src/a.js", "an ignored file is in the way");
    assert.equal(repo.read("src/a.js/kept.log"), "kept\n");
  });

  it("AC-9: when .gitignore can't be restored, the ignored file it covered is kept", () => {
    const repo = makeRepo();
    repo.write(".gitignore", "ignored/\n");
    repo.write("ignored/kept.txt", "kept\n");
    const tree = start(repo.dir);
    repo.write(".gitignore", "");
    repo.loseBlob(tree, ".gitignore");
    assertNotRestored(run(repo.dir, "--undo", tree), ".gitignore");
    assert.equal(repo.read("ignored/kept.txt"), "kept\n");
  });

  it("AC-9: --undo with a bad hash, wrong arguments or no git repo changes nothing", () => {
    const repo = makeRepo();
    const tree = start(repo.dir);
    repo.write("src/a.js", "refactored\n");
    repo.write("src/added.js", "added\n");
    const now = repo.treeNow();
    for (const [cwd, ...args] of [
      [repo.dir, "0123456789".repeat(4)],
      [repo.dir],
      [repo.dir, tree, tree],
      [tmp(), tree],
    ]) {
      const r = run(cwd, "--undo", ...args);
      assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
      assert.match(r.stderr, /^refactor-check: [^\n]+\n$/);
    }
    assert.equal(repo.treeNow(), now);
    // The same repo accepts its real snapshot, so the arguments were refused.
    assertRestored(run(repo.dir, "--undo", tree), 2);
  });
});
