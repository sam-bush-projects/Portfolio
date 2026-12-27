// `npm run handoffs`: the open handoffs. Spec: docs/specs/usage-handoff.md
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
});
