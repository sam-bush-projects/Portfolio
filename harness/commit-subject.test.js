const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { exists, readText, repoRoot, section } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const script = path.join(repoRoot, "scripts/commit-subject.mjs");
const types =
  "feat fix docs chore refactor test ci build perf style revert".split(" ");
const format = "<type>(<scope>): <summary>";
// A subject of exactly `n` characters.
const sized = (n) => "feat: " + "x".repeat(n - "feat: ".length);

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "commit-subject-"));
  temps.push(dir);
  return dir;
}

function run(...args) {
  return spawnSync(process.execPath, [script, ...args], {
    env: cleanEnv(),
    encoding: "utf8",
  });
}

function checkMessage(text) {
  const file = path.join(tempDir(), "COMMIT_EDITMSG");
  fs.writeFileSync(file, text);
  return run("--file", file);
}
const checkSubject = (subject) => checkMessage(`${subject}\n`);
const checkTitle = (title) => run("--title", title);

function assertPasses({ status, stdout, stderr }, label) {
  assert.deepEqual(
    { status, stdout, stderr },
    { status: 0, stdout: "", stderr: "" },
    label,
  );
}

// Exit 1 with one `commit-subject: <reason>: "<subject>"` line; returns the
// reason, so that an assertion on it can't be satisfied by the quoted subject.
function reasonFor({ status, stdout, stderr }, subject) {
  assert.equal(status, 1, `${JSON.stringify(subject)}: ${stderr}`);
  assert.equal(stdout, "");
  const match = /^commit-subject: (.+?): "(.*)"\n$/.exec(stderr);
  assert.ok(match, `unexpected stderr: ${JSON.stringify(stderr)}`);
  assert.equal(match[2].trimEnd(), subject.trimEnd());
  return match[1];
}

describe("commit-conventions", () => {
  it("AC-1: good commit subjects pass", () => {
    const subjects = [
      "feat: add x",
      "fix(harness): y",
      "feat!: drop z",
      "docs(specs): w (slug 1/2)",
      "Merge branch 'master' into x",
      'Revert "feat: x"',
      'Reapply "feat: x"',
      "fixup! feat: x",
      sized(72),
      // Every allowed type, and a scope with digits and "-".
      ...types.map((type) => `${type}: x`),
      "chore(deps-2)!: bump x",
      // Git's own subjects pass whatever their length.
      `Merge ${"x".repeat(100)}`,
      `Revert "${sized(72)}"`,
      `Reapply "${sized(72)}"`,
      `fixup! ${sized(72)}`,
      `squash! ${sized(72)}`,
      `amend! ${sized(72)}`,
      // 72 characters counted by code point, not by UTF-16 unit.
      "feat: " + "\u{1F600}".repeat(66),
    ];
    for (const subject of subjects) {
      assertPasses(checkSubject(subject), subject);
    }
  });

  it("AC-2: bad subjects and titles fail with a reason naming the broken part", () => {
    const subjects = [
      ["Add the spec", /type/i],
      ["feat:no space", /space/i],
      ["feat:  two spaces", /space/i],
      ["feat: ", /summary/i],
      ["feat(): x", /scope/i],
      ["feature: x", /type/i],
      ["feat(Harness): x", /scope/i],
      [sized(73), /\b72\b/],
    ];
    for (const [subject, part] of subjects) {
      assert.match(reasonFor(checkSubject(subject), subject), part, subject);
    }

    const unknown = reasonFor(checkSubject("feature: x"), "feature: x");
    for (const type of types) {
      assert.match(unknown, new RegExp(`\\b${type}\\b`), type);
    }

    for (const title of ["Merge my changes", "fixup! feat: x"]) {
      assert.match(reasonFor(checkTitle(title), title), /type/i, title);
    }
    assertPasses(checkTitle(sized(100)), "title of 100 characters");
    assert.match(reasonFor(checkTitle(sized(101)), sized(101)), /\b100\b/);
  });

  it("AC-3: --file judges the first real line, and wrong use exits 2", () => {
    const head = "\n# Please enter the message\n\n#\n";
    assertPasses(
      checkMessage(`${head}feat: add x\n\nAdd the body\n`),
      "good subject after blank and # lines",
    );
    reasonFor(checkMessage(`${head}Add x\nfeat: add x\n`), "Add x");

    for (const text of ["", "\n\n", head]) {
      const { status, stderr } = checkMessage(text);
      assert.equal(status, 1, JSON.stringify(text));
      assert.match(stderr, /^commit-subject: [^\n]+\n$/);
    }

    // A title is taken as it is: empty and "#" text are not skipped.
    reasonFor(checkTitle(""), "");
    reasonFor(checkTitle("# x"), "# x");
    // Control characters can't split the report over several lines.
    const split = checkTitle("Bad\nsecond\rthird");
    assert.equal(split.status, 1, split.stderr);
    assert.match(split.stderr, /^commit-subject: [^\r\n]+\n$/);

    const dir = tempDir();
    const wrong = [
      [],
      ["--nope"],
      ["--nope", "feat: x"],
      ["--file"],
      ["--title"],
      ["--file", path.join(dir, "missing")],
      ["--file", dir],
    ];
    for (const args of wrong) {
      const { status, stdout, stderr } = run(...args);
      const label = JSON.stringify(args);
      assert.equal(status, 2, `${label}: ${stderr}`);
      assert.equal(stdout, "", label);
      assert.match(stderr, /^commit-subject: .*usage/i, label);
    }
  });

  it("AC-4: the commit-msg hook stops a bad subject and lets a good one in", () => {
    const hooks = [".githooks/commit-msg", ".githooks/pre-commit"];
    for (const file of [...hooks, ".githooks/find-node.sh"]) {
      assert.ok(exists(file), `${file} is missing`);
    }
    for (const hook of hooks) {
      const mode = fs.statSync(path.join(repoRoot, hook)).mode;
      assert.equal(mode & 0o111, 0o111, `${hook} is not executable`);
      const text = readText(hook);
      assert.match(text, /^\s*\.\s+.*find-node\.sh/m, hook);
      assert.match(text, /\bfind_node\b/, hook);
      assert.doesNotMatch(text, /^find_node\s*\(\)/m, hook);
    }
    assert.match(readText(".githooks/find-node.sh"), /^find_node\s*\(\)/m);

    // pre-commit is not copied: it would run the whole check.
    const dir = tempDir();
    for (const file of [
      ".githooks/commit-msg",
      ".githooks/find-node.sh",
      "scripts/commit-subject.mjs",
    ]) {
      assert.ok(exists(file), `${file} is missing`);
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.copyFileSync(path.join(repoRoot, file), path.join(dir, file));
    }
    const options = { cwd: dir, env: cleanEnv(), encoding: "utf8" };
    const git = (...args) => execFileSync("git", args, options);
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", ".githooks");
    git("add", "-A");
    const commit = (subject) =>
      spawnSync("git", ["commit", "-m", subject], options);
    const commits = () => git("rev-list", "--all", "--count").trim();

    const bad = commit("Add x");
    assert.notEqual(bad.status, 0, "a bad subject was committed");
    assert.match(bad.stderr, /^commit-subject: .+: "Add x"$/m);
    assert.equal(commits(), "0");

    const good = commit("feat: add x");
    assert.equal(good.status, 0, good.stderr);
    assert.equal(commits(), "1");
  });

  it("AC-5: AGENTS.md and open-pr show the format", () => {
    const conventions = section(readText("AGENTS.md"), "Conventions");
    const commits = conventions
      .split("\n")
      .find((line) => line.startsWith("- **Commits:**"));
    assert.ok(commits, "no Commits line in Conventions");
    assert.ok(commits.includes(format), commits);
    assert.ok(commits.includes("scripts/commit-subject.mjs"), commits);
    assert.match(commits, /PR titles?/i);

    const steps = section(
      readText(".claude/skills/open-pr/SKILL.md"),
      "Steps",
    ).split(/^(?=\d+\. )/m);
    for (const number of [4, 10]) {
      const step = steps.find((text) => text.startsWith(`${number}. `));
      assert.ok(step, `no step ${number}`);
      assert.ok(step.includes(format), `step ${number}: ${step}`);
    }
  });
});
