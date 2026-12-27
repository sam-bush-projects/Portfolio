// `npm run handoffs`: the open handoffs and the cleanup that is due. Spec: docs/specs/usage-handoff.md
const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { repoRoot, readJson } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SCRIPT = path.join(repoRoot, "scripts", "handoffs.mjs");
const NOTHING = "handoffs: nothing to pick up";
const NOTHING_DUE = "handoffs: nothing to clean up";

const spec = (status) => `---\nstatus: ${status}\n---\n\n# x\n`;
const noSpec = (next) => `---\nspec: none\n---\n\n## Next session\n\n${next}\n`;

/** A handoff for docs/specs/<name>.md with one Slices row per state. */
function handoff(name, states, next, plan = "The plan.") {
  const rows = states.map((state, i) => `| ${i + 1} | ${state} | b | |`);
  const slices = `| # | State | Branch | PR |\n| - | - | - | - |\n${rows.join("\n")}`;
  return `---\nspec: docs/specs/${name}.md\n---\n\n## Plan\n\n${plan}\n\n## Slices\n\n${slices}\n\n## Next session\n\n${next}\n`;
}

const line = (file, state, now) =>
  `open: docs/handoffs/${file}.md · ${state} · Now: ${now}`;
const stale = (file, status) =>
  `cleanup: docs/handoffs/${file}.md (spec ${status})`;
const merged = (name) => `cleanup: branch ${name} (merged into origin/master)`;
const tree = (dir, name) => `cleanup: worktree ${dir} (branch ${name} merged)`;
/** The cleanup lines; the spec fixes no order, so they are sorted. */
const cleanup = (out) => out.filter((l) => l.startsWith("cleanup: ")).sort();

describe("usage-handoff", () => {
  const tmpDirs = [];
  after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true })));

  function write(dir, files) {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
  }

  function tmp() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "handoffs-cli-"));
    tmpDirs.push(dir);
    return dir;
  }

  function git(cwd, ...args) {
    const config = [
      "user.name=harness",
      "user.email=harness@example.invalid",
      "commit.gpgsign=false",
      "core.hooksPath=/dev/null",
    ].flatMap((c) => ["-c", c]);
    const options = { cwd, env: cleanEnv(), encoding: "utf8" };
    const r = spawnSync("git", [...config, ...args], options);
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout;
  }

  /** One commit with origin/master on it; `files` stay uncommitted. */
  function repo(files = {}) {
    const dir = tmp();
    git(dir, "init", "-q", "-b", "master");
    git(dir, "commit", "-q", "--allow-empty", "-m", "base");
    git(dir, "update-ref", "refs/remotes/origin/master", "HEAD");
    write(dir, files);
    return dir;
  }

  function run(cwd) {
    assert.ok(fs.existsSync(SCRIPT), "scripts/handoffs.mjs is missing");
    const env = { ...cleanEnv(), GIT_CEILING_DIRECTORIES: os.tmpdir() };
    return spawnSync(process.execPath, [SCRIPT], {
      cwd,
      env,
      encoding: "utf8",
    });
  }

  /** The stdout lines of a run that must succeed. */
  function lines(cwd) {
    const r = run(cwd);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    return r.stdout.trimEnd().split("\n");
  }
  const open = (out) => out.filter((l) => l.startsWith("open: "));

  it("AC-7: package.json has the handoffs script", () => {
    const { scripts } = readJson("package.json");
    assert.equal(scripts.handoffs, "node scripts/handoffs.mjs");
  });

  it("AC-7: each open handoff is one line, from any subfolder, and nothing is written", () => {
    const dir = repo({
      "docs/specs/x.md": spec("approved"),
      "docs/handoffs/a.md": handoff(
        "x",
        ["merged", "in progress"],
        "Now: run the AC-3 test",
      ),
      "docs/handoffs/b.md": noSpec("Now: re-run CI"),
      "sub/dir/README.md": "# sub\n",
    });
    const before = git(dir, "status", "--porcelain", "-uall");
    const expected = [
      line("a", "slice 2 in progress", "run the AC-3 test"),
      line("b", "no slices", "re-run CI"),
    ];
    const out = lines(dir);
    assert.deepEqual(open(out), expected);
    assert.ok(!out.includes(NOTHING));
    assert.deepEqual(open(lines(path.join(dir, "sub", "dir"))), expected);
    assert.equal(git(dir, "status", "--porcelain", "-uall"), before);
  });

  it("AC-7: with no handoff to pick up it says so", () => {
    for (const files of [
      {},
      { "docs/handoffs/_template.md": noSpec("Now: <next>") },
      {
        "docs/specs/done.md": spec("implemented # approved | implemented"),
        "docs/specs/old.md": spec("superseded"),
        "docs/handoffs/done.md": handoff("done", ["merged"], "Now: nothing"),
        "docs/handoffs/old.md": handoff("old", ["in progress"], "Now: no"),
      },
    ]) {
      const out = lines(repo(files));
      assert.ok(out.includes(NOTHING), out.join("\n"));
      assert.deepEqual(open(out), []);
    }
  });

  it("AC-7: open lines are sorted and name the first slice not merged", () => {
    const dir = repo({
      // A trailing comment on the status, and b's spec file is missing.
      "docs/specs/x.md": spec("approved # draft | approved | implemented"),
      "docs/handoffs/c.md": handoff("x", ["merged", "merged"], "Now: live"),
      "docs/handoffs/a.md": handoff(
        "x",
        ["merged", "in review", "not started"],
        "Now: first",
      ),
      "docs/handoffs/b.md": handoff("gone", ["not started"], "Now: second"),
    });
    assert.deepEqual(open(lines(dir)), [
      line("a", "slice 2 in review", "first"),
      line("b", "slice 1 not started", "second"),
      line("c", "all slices merged", "live"),
    ]);
  });

  it("AC-7: only a filled Now: line in Next session counts, else Now: none", () => {
    const start = "Start line: `Build slice 1`.";
    const fence = "```sh\n# rerun it\nnpm run check\n```";
    const dir = repo({
      "docs/handoffs/a.md": handoff("x", ["not started"], start),
      "docs/handoffs/b.md": handoff("x", ["not started"], start, "Now: plan"),
      "docs/handoffs/c.md": handoff("x", ["not started"], `Now:\n\n${start}`),
      // A shell comment in a code fence does not end the section.
      "docs/handoffs/d.md": noSpec(`${fence}\n\nNow: re-run CI`),
    });
    assert.deepEqual(open(lines(dir)), [
      ...["a", "b", "c"].map((f) => line(f, "slice 1 not started", "none")),
      line("d", "no slices", "re-run CI"),
    ]);
  });

  it("AC-7: outside a git repo it exits 1 with one handoffs: line on stderr", () => {
    const r = run(tmp());
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^handoffs: [^\n]+\n$/);
  });

  /** Commits `file` on the current branch. */
  function commit(dir, file, text = `${file}\n`) {
    write(dir, { [file]: text });
    git(dir, "add", file);
    git(dir, "commit", "-q", "-m", `change ${file}`);
  }

  const syncOrigin = (dir) =>
    git(dir, "update-ref", "refs/remotes/origin/master", "master");

  /** Two commits on `name`, squash-merged, so its tip is not in origin/master. */
  function squashMerged(dir, name) {
    git(dir, "switch", "-q", "-c", name, "master");
    commit(dir, `${name}-one.txt`);
    commit(dir, `${name}-two.txt`);
    git(dir, "switch", "-q", "master");
    git(dir, "merge", "-q", "--squash", name);
    git(dir, "commit", "-q", "-m", `squash ${name}`);
    syncOrigin(dir);
  }

  /** A branch with a commit that origin/master lacks. */
  function unmerged(dir, name) {
    git(dir, "switch", "-q", "-c", name, "master");
    commit(dir, `${name}.txt`);
    git(dir, "switch", "-q", "master");
  }

  /** Adds a worktree at `at` and returns its path as git prints it. */
  function worktree(dir, at, ...rest) {
    git(dir, "worktree", "add", "-q", at, ...rest);
    return path.join(fs.realpathSync(dir), at);
  }

  it("AC-8: a finished handoff, a squash-merged branch and its worktree are the three cleanup lines", () => {
    const dir = repo({
      "docs/specs/done.md": spec("implemented"),
      "docs/specs/x.md": spec("approved"),
      "docs/handoffs/done.md": handoff("done", ["merged"], "Now: nothing"),
      "docs/handoffs/x.md": handoff("x", ["in progress"], "Now: go on"),
    });
    squashMerged(dir, "squashed");
    // master moves on, so the branch's tree differs from origin/master's.
    commit(dir, "later.txt");
    syncOrigin(dir);
    unmerged(dir, "wip");
    // A tag of the same name must not change the printed branch name.
    git(dir, "tag", "squashed", "master");
    git(dir, "switch", "-q", "-c", "current");
    const at = worktree(dir, ".claude/worktrees/squashed", "squashed");
    const state = () =>
      git(dir, "for-each-ref") + git(dir, "worktree", "list", "--porcelain");
    const before = state();

    const out = lines(dir);
    assert.deepEqual(open(out), [line("x", "slice 1 in progress", "go on")]);
    // Nothing for the unmerged branch, the current branch or master.
    assert.deepEqual(
      cleanup(out),
      [
        stale("done", "implemented"),
        merged("squashed"),
        tree(at, "squashed"),
      ].sort(),
    );
    assert.ok(!out.includes(NOTHING_DUE));
    assert.equal(state(), before);
    assert.ok(fs.existsSync(path.join(dir, "docs/handoffs/done.md")));
  });

  it("AC-8: with nothing due it says so, and lists no unmerged branch, current branch or master", () => {
    const dir = repo({
      "docs/specs/x.md": spec("approved"),
      "docs/handoffs/x.md": handoff("x", ["in progress"], "Now: go on"),
    });
    unmerged(dir, "wip");
    // master and `current` would both change nothing.
    git(dir, "switch", "-q", "-c", "current");
    worktree(dir, ".claude/worktrees/wip", "wip");
    assert.deepEqual(lines(dir), [
      line("x", "slice 1 in progress", "go on"),
      NOTHING_DUE,
    ]);
  });

  it("AC-8: an orphan branch and a branch that conflicts are not listed and stop nothing", () => {
    const dir = repo();
    squashMerged(dir, "finished");
    git(dir, "switch", "-q", "--orphan", "gh-pages");
    commit(dir, "index.html");
    git(dir, "switch", "-q", "master");
    git(dir, "switch", "-q", "-c", "clash");
    commit(dir, "same.txt", "from the branch\n");
    git(dir, "switch", "-q", "master");
    commit(dir, "same.txt", "from master\n");
    syncOrigin(dir);
    assert.deepEqual(cleanup(lines(dir)), [merged("finished")]);
  });

  it("AC-8: from a linked worktree it lists the merged ones, and no worktree outside .claude/worktrees/", () => {
    const dir = repo({
      "docs/specs/old.md": spec("superseded"),
      "docs/handoffs/old.md": handoff("old", ["merged"], "Now: nothing"),
    });
    squashMerged(dir, "finished");
    squashMerged(dir, "elsewhere");
    const at = worktree(dir, ".claude/worktrees/finished", "finished");
    worktree(dir, "outside", "elsewhere");
    worktree(dir, ".claude/worktrees/detached", "--detach", "master");
    const here = worktree(
      dir,
      ".claude/worktrees/here",
      "-b",
      "here",
      "master",
    );
    // The linked worktree has no docs of its own: give it the finished handoff.
    for (const file of ["docs/specs/old.md", "docs/handoffs/old.md"]) {
      write(here, { [file]: fs.readFileSync(path.join(dir, file), "utf8") });
    }
    assert.deepEqual(
      cleanup(lines(here)),
      [
        stale("old", "superseded"),
        merged("elsewhere"),
        merged("finished"),
        tree(at, "finished"),
      ].sort(),
    );
  });

  it("AC-8: a quoted spec: value is unquoted", () => {
    const quoted = (name, next) =>
      handoff(name, ["in progress"], next).replace(
        `docs/specs/${name}.md`,
        `"$&"`,
      );
    const dir = repo({
      "docs/specs/done.md": spec("implemented"),
      "docs/specs/x.md": spec("approved"),
      "docs/handoffs/done.md": quoted("done", "Now: nothing"),
      "docs/handoffs/x.md": quoted("x", "Now: go on"),
    });
    const out = lines(dir);
    assert.deepEqual(open(out), [line("x", "slice 1 in progress", "go on")]);
    assert.deepEqual(cleanup(out), [stale("done", "implemented")]);
  });

  it("AC-8: without origin/master it exits 1 with one handoffs: line and nothing on stdout", () => {
    const dir = repo({ "docs/handoffs/b.md": noSpec("Now: re-run CI") });
    git(dir, "update-ref", "-d", "refs/remotes/origin/master");
    const r = run(dir);
    assert.equal(r.status, 1, r.stdout);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^handoffs: [^\n]*origin\/master[^\n]*\n$/);
  });
});
