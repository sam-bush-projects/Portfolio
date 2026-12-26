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

const gitIn =
  (cwd) =>
  (...args) =>
    execFileSync("git", args, {
      cwd,
      env: cleanEnv(),
      encoding: "utf8",
    }).trim();
const git = gitIn(dir);

function commit(file, text, cwd = dir) {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), `${text}\n`);
  gitIn(cwd)("add", "-A");
  gitIn(cwd)("commit", "-q", "--no-verify", "-m", text);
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

const run = (...args) => runIn(dir, ...args);

function runIn(cwd, ...args) {
  assert.ok(fs.existsSync(SCRIPT), "scripts/pr-conflicts.mjs is missing");
  const options = { cwd, env: cleanEnv(), encoding: "utf8" };
  return spawnSync(process.execPath, [SCRIPT, ...args], options);
}

function assertRun(args, status, stdout) {
  const result = run(...args);
  assert.equal(result.status, status, `${args.join(" ")}: ${result.stderr}`);
  assert.equal(result.stdout, stdout, args.join(" "));
}

// For --all: pr/1 and pr/2 conflict in a.md, pr/3 is clean, pr/4 conflicts with
// origin/master. pr/5 and pr/6 add the same `x|y.md`, and pr/child is stacked on
// pr/5. pr/many and pr/more add the same 12 files.
const all = fs.mkdtempSync(path.join(os.tmpdir(), "pr-conflicts-all-"));
after(() => fs.rmSync(all, { recursive: true }));
const g = gitIn(all);
const MANY = Array.from({ length: 12 }, (_, i) => `f${i + 10}.md`);

g("init", "-q", "-b", "master");
g("config", "user.name", "T");
g("config", "user.email", "t@example.invalid");
g("config", "commit.gpgsign", "false");
commit("a.md", "base", all);
g("branch", "start");
commit("main.md", "master", all);
g("update-ref", "refs/remotes/origin/master", "HEAD");
for (const [branch, files, from = "start"] of [
  ["pr/1", ["a.md"]],
  ["pr/2", ["a.md"]],
  ["pr/3", ["clean.md"]],
  ["pr/4", ["main.md"]],
  ["pr/5", ["x|y.md"]],
  ["pr/6", ["x|y.md"]],
  ["pr/child", ["child.md"], "pr/5"],
  ["pr/many", MANY],
  ["pr/more", MANY],
]) {
  g("checkout", "-q", "-b", branch, from);
  for (const file of files) commit(file, branch, all);
}
g("update-ref", "refs/remotes/origin/pr/8", "pr/5");

function report(...refs) {
  const result = runIn(all, "--all", "--json", ...refs);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

// The table row of `comment` about the PR shown as `name`.
function row(comment, name) {
  assert.ok(comment?.startsWith("<!-- pr-conflicts -->"), comment);
  assert.match(comment, /^\| PR \| Files \|$/m);
  const found = comment.split("\n").find((l) => l.startsWith(`| ${name} |`));
  assert.ok(found, `no row for ${name} in:\n${comment}`);
  return found;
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

  it("AC-4: --all --json comments on both PRs of a conflicting pair, and lists one that conflicts with origin/master", () => {
    const state = () => [g("status", "--porcelain"), g("for-each-ref")];
    const before = state();
    const { mainConflicts, comments } = report("pr/1", "pr/2", "pr/3", "pr/4");
    assert.deepEqual(mainConflicts, ["pr/4"]);
    assert.deepEqual(Object.keys(comments).sort(), ["pr/1", "pr/2"]);
    assert.equal(row(comments["pr/1"], "pr/2"), "| pr/2 | `a.md` |");
    assert.equal(row(comments["pr/2"], "pr/1"), "| pr/1 | `a.md` |");
    assert.deepEqual(state(), before);
  });

  it("AC-4: a | in a path is escaped, a stacked pair is left out, and origin/pr/8 has the key 8", () => {
    const { comments } = report("origin/pr/8", "pr/child", "pr/6");
    assert.deepEqual(Object.keys(comments).sort(), ["8", "pr/6", "pr/child"]);
    assert.equal(row(comments["pr/6"], "#8"), "| #8 | `x\\|y.md` |");
    row(comments["8"], "pr/6");
    row(comments["pr/child"], "pr/6");
    assert.doesNotMatch(comments["8"], /pr\/child/);
    assert.doesNotMatch(comments["pr/child"], /#8/);
  });

  it("AC-4: no refs gives an empty result; --all without --json, --json alone, or --all with --head, exits 2", () => {
    assert.deepEqual(report(), { mainConflicts: [], comments: {} });
    for (const args of [
      ["--all", "pr/1", "pr/2"],
      ["--json", "pr/1", "pr/2"],
      ["--all", "--json", "--head", "pr/1", "pr/2"],
    ]) {
      const result = runIn(all, ...args);
      assert.equal(result.status, 2, `${args}: ${result.stderr}`);
      assert.equal(result.stdout, "", `${args}`);
      assert.match(result.stderr, /^pr-conflicts: [^\n]+\n$/, `${args}`);
    }
  });

  it("AC-4: more than 10 files in one pair shows 10 and `+<n> more`", () => {
    const { comments } = report("pr/many", "pr/more");
    const found = row(comments["pr/many"], "pr/more");
    assert.equal(found.match(/`f\d\d\.md`/g)?.length, 10, found);
    assert.match(found, /\+2 more/);
  });
});
