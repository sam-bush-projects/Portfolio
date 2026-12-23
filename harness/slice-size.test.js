const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot, readText, section, table } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const script = path.join(repoRoot, "scripts/slice-size.mjs");
const overTarget = " — over target: say why it is one slice under Risks";
const agentsMd = `## Limits

| Limit | Value | Where set |
| --- | --- | --- |
| Core lines per slice | 400 | x |
| Core lines per slice, hard cap | 600 | x |
`;
const line = (n, specs = "none") =>
  `slice-size: ${n} core lines (target 400, cap 600), specs touched: ${specs}`;
const lines = (n, prefix = "line") =>
  Array.from({ length: n }, (_, i) => `${prefix} ${i}\n`).join("");

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

// A repo on branch `work`, cut from `main` after one commit of `files`.
function repo(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slice-size-"));
  temps.push(dir);
  const feed = (input, ...args) => {
    const options = { cwd: dir, env: cleanEnv(), encoding: "utf8", input };
    return execFileSync("git", args, options).trim();
  };
  const git = (...args) => feed("", ...args);
  const write = (name, text) => {
    fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  const all = { "AGENTS.md": agentsMd, ...files };
  for (const [name, text] of Object.entries(all)) write(name, text);
  git("add", "-A");
  git("commit", "-q", "-m", "change");
  git("switch", "-q", "-c", "work");
  const run = (base = "main") =>
    spawnSync(process.execPath, [script, "--base", base], {
      cwd: dir,
      env: cleanEnv(),
      encoding: "utf8",
    });
  return { git, feed, write, run };
}

function assertLine({ status, stdout, stderr }, expected, code = 0) {
  assert.equal(stdout, `${expected}\n`, stderr);
  assert.equal(status, code);
}

function assertError({ status, stdout, stderr }, pattern = /^slice-size:/) {
  assert.equal(stdout, "");
  assert.match(stderr, /^slice-size:[^\n]*\n$/);
  assert.match(stderr, pattern);
  assert.equal(status, 2);
}

// 40 tracked lines (20 replaced) and 10 untracked, plus what must not count.
function mixedRepo() {
  const fixture = "test-support/fixtures/big.txt";
  const r = repo({
    "app.js": lines(20, "old"),
    "indent.js": "if (a) {\nb();\n}\n",
    "package-lock.json": "{}\n",
    [fixture]: "",
  });
  r.write("app.js", lines(20, "new"));
  r.write("indent.js", "if (a) {\n  b();\n}\n");
  r.write("package-lock.json", lines(3000));
  r.write(fixture, lines(500));
  r.write("added.js", lines(10));
  return r;
}

function sized(n) {
  const r = repo();
  r.write("big.js", lines(n));
  return r;
}

describe("vertical-slices", () => {
  it("AC-6: the mixed change is 50 core lines", () => {
    assertLine(mixedRepo().run(), line(50));
  });

  it("AC-6: a later commit on the base changes nothing", () => {
    const r = mixedRepo();
    // Add a commit to main without touching the working tree of `work`.
    const blob = r.feed(lines(70), "hash-object", "-w", "--stdin");
    const entry = `100644 blob ${blob}\tlater.js\n`;
    const tree = r.feed(`${r.git("ls-tree", "main")}\n${entry}`, "mktree");
    const commit = r.git("commit-tree", tree, "-p", "main", "-m", "later");
    r.git("update-ref", "refs/heads/main", commit);
    assertLine(r.run(), line(50));
  });

  it("AC-6: a file moved with no edits counts 0 lines", () => {
    const r = repo({ "old.js": lines(120) });
    r.git("config", "diff.renames", "false");
    r.git("mv", "old.js", "new.js");
    assertLine(r.run(), line(0));
  });

  it("AC-7: 450 lines is over target and exits 0", () => {
    assertLine(sized(450).run(), line(450) + overTarget);
  });

  it("AC-7: 650 lines is over cap and exits 1", () => {
    assertLine(sized(650).run(), `${line(650)} — over cap`, 1);
  });

  it("AC-7: two specs are named and exit 1", () => {
    const r = repo();
    for (const name of ["alpha", "beta", "README", "_template"])
      r.write(`docs/specs/${name}.md`, "text\n");
    const expected = `${line(4, "alpha, beta")} — more than one spec`;
    assertLine(r.run(), expected, 1);
  });

  it("AC-7: an unknown base ref exits 2 with one stderr line", () => {
    assertError(sized(1).run("no-such-ref"));
  });

  it("AC-7: a missing cap row exits 2 and names the row", () => {
    const r = sized(1);
    r.write("AGENTS.md", agentsMd.replace(/^.*hard cap.*\n/m, ""));
    assertError(r.run(), /Core lines per slice, hard cap/);
  });

  it("AC-8: open-pr measures before the commit and stops on exit 1", () => {
    const skill = readText(".claude/skills/open-pr/SKILL.md");
    const steps = section(skill, "Steps").split(/\n(?=\d+\. )/);
    const measure = steps.findIndex((s) => s.includes("npm run slice:size"));
    const commit = steps.findIndex((s) => s.includes("git commit"));
    assert.ok(measure >= 0, "no step runs npm run slice:size");
    assert.ok(measure < commit, "slice:size must come before the commit");
    const step = steps[measure];
    assert.match(step, /over target[^.]*Risks/i);
    assert.match(step, /without stopping|do(n't| not) stop|carry on|continue/i);
    assert.match(step, /exit(s| code)? 1\b[^.]*\bstop[^.]*\bask/i);
    const stops = section(skill, "Stop and report if").split(/\n(?=- )/);
    assert.ok(
      stops.some((s) => /slice:size/.test(s) && /exits? (code )?1\b/.test(s)),
      "Stop and report if does not cover slice:size exit 1",
    );
  });

  it("AC-8: the PR template has a Slice line and names slice size", () => {
    const template = readText(".github/pull_request_template.md");
    assert.match(section(template, "Spec"), /^Slice: <n> of <m>$/m);
    const comments = section(template, "Risks").match(/<!--[\s\S]*?-->/g);
    assert.match((comments ?? []).join("\n"), /slice size/i);
  });

  it("AC-8: package.json, Commands and Limits name the command", () => {
    const { scripts } = JSON.parse(readText("package.json"));
    assert.equal(scripts["slice:size"], "node scripts/slice-size.mjs");
    const agents = readText("AGENTS.md");
    assert.match(section(agents, "Commands"), /`npm run slice:size/);
    const row = table(section(agents, "Limits")).find(
      (r) => r.Limit === "Core lines per slice, hard cap",
    );
    assert.equal(row?.Value, "600");
    assert.match(row?.["Where set"] ?? "", /scripts\/slice-size\.mjs/);
  });
});
