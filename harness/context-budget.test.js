const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { cleanEnv } = require("../test-support/clean-env.cjs");
const {
  repoRoot,
  readText,
  section,
  readLimit,
  relativeLinks,
} = require("./helpers");

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

// Required inside, so a test that never checks fails for its own reason.
const check = (root) => require("./context-budget").checkContextBudget(root);

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "context-budget-"));
  temps.push(root);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

// "é" is 2 bytes, so counting characters instead of bytes gives a lower size.
const agentsMd = (cap) => `# AGENTS é

## Limits

| Limit | Value | Where set |
| --- | --- | --- |
| AGENTS.md size | ${cap} | x |
`;
const size = Buffer.byteLength(agentsMd(100));

const skill = `# A skill

## Read first

- The approved spec.
- \`AGENTS.md\` (Conventions).
- \`AGENTS.md\` (in context): Conventions.
- \`backend/AGENTS.md\` and the package \`AGENTS.md\` files.

## Steps

1. Follow the agent order in \`AGENTS.md\`.
2. Update \`AGENTS.md\`.
3. Read the spec. Update \`AGENTS.md\`.
`;

const agent = `# An agent

## Steps

1. Read the spec and \`AGENTS.md\`.
2. Read \`AGENTS.md\` (in context): Commands.
3. Read \`backend/AGENTS.md\`, the package \`AGENTS.md\` files and [it](frontend/AGENTS.md).
4. Read the \`AGENTS.md\` of each package the spec lists.
5. Update \`AGENTS.md\`, the package \`AGENTS.md\` files and \`docs/\`.
6. Read \`AGENTS.md\` (in context), then read the spec and \`AGENTS.md\`.
`;

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, env: cleanEnv(), stdio: "pipe" });

/** A temp project in git with every file tracked, then `untracked` added. */
function repo(files, untracked = {}) {
  const root = project(files);
  git(root, "init", "-q");
  git(root, "add", ".");
  for (const [file, text] of Object.entries(untracked)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const rulePath = (name) => `.claude/rules/${name}.md`;
const rule = (...globs) =>
  `---\npaths:\n${globs.map((g) => `  - "${g}"\n`).join("")}---\n\n# A rule\n`;
const naming = (...names) =>
  `${agentsMd(100000)}\n${names.map((n) => `Read \`${rulePath(n)}\`.\n`).join("")}`;

const problem = (name, text) => `context-budget: ${rulePath(name)}: ${text}`;
const noPaths = (name) =>
  problem(name, "`paths:` must be a non-empty list of globs");
const noMatch = (name, glob) =>
  problem(name, `\`paths:\` glob "${glob}" matches no tracked file`);
const unnamed = (name) =>
  problem(name, "AGENTS.md never names it; add a pointer");

describe("context-budget", () => {
  it("AC-1: AGENTS.md is held to its size row in bytes", () => {
    const run = (text) => check(project({ "AGENTS.md": text }));
    assert.deepEqual(run(agentsMd(size - 1)), [
      `context-budget: AGENTS.md is ${size} bytes, cap ${size - 1} (AGENTS.md Limits)`,
    ]);
    assert.deepEqual(run(agentsMd(size)), []);
    assert.deepEqual(run(agentsMd(size).replace(/^\| AGENTS.*\n/m, "")), [
      'context-budget: AGENTS.md Limits has no "AGENTS.md size" row',
    ]);

    assert.deepEqual(check(repoRoot), []);
    const cap = readLimit(readText("AGENTS.md"), "AGENTS.md size");
    assert.ok(cap <= 30500, `AGENTS.md size row is ${cap}`);
  });

  it("AC-2: a skill or agent that says to re-read AGENTS.md is reported", () => {
    const skillPath = ".claude/skills/demo/SKILL.md";
    const agentPath = ".claude/agents/demo.md";
    const messages = check(
      project({
        "AGENTS.md": agentsMd(100000),
        [skillPath]: skill,
        [agentPath]: agent,
      }),
    );
    // Skill line 6 is under Read first; agent lines 5 and 10 say "read".
    const expected = [`${agentPath}:10`, `${agentPath}:5`, `${skillPath}:6`];
    const found = messages.map(
      (message) => /\.claude\/[\w./-]+:\d+/.exec(message)?.[0] ?? message,
    );
    assert.deepEqual(found.sort(), expected);
  });

  it("AC-3: Status is short and links out, and Limits rows are unpadded", () => {
    const text = readText("AGENTS.md");
    const status = section(text, "Status").trim();
    const bytes = Buffer.byteLength(status);
    assert.ok(bytes <= 600, `Status is ${bytes} bytes`);
    const links = relativeLinks(status);
    for (const target of ["docs/specs/README.md", "docs/setup.md"]) {
      assert.ok(links.includes(target), `Status has no link to ${target}`);
    }

    const rows = section(text, "Limits")
      .split("\n")
      .filter((line) => line.startsWith("|") && !/^[|: -]+$/.test(line));
    assert.ok(rows.length > 1, "Limits has no table");
    const padded = rows.filter((row) =>
      row
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .some((cell) => cell !== ` ${cell.trim()} `),
    );
    assert.equal(padded.length, 0, `${padded.length} padded Limits rows`);
  });

  it("AC-2: ./AGENTS.md is a re-read, each package's AGENTS.md is not", () => {
    const agentPath = ".claude/agents/demo.md";
    const run = (step) =>
      check(
        project({
          "AGENTS.md": agentsMd(100000),
          [agentPath]: `# An agent\n\n${step}\n`,
        }),
      ).map(
        (message) => /\.claude\/[\w./-]+:\d+/.exec(message)?.[0] ?? message,
      );
    assert.deepEqual(run("Read `./AGENTS.md`."), [`${agentPath}:3`]);
    assert.deepEqual(run("Read each package's `AGENTS.md`."), []);
  });

  it("AC-4: a rule file without a paths list is reported", () => {
    const cases = {
      "no-frontmatter": "# A rule\n",
      "no-paths": "---\ndescription: x\n---\n\n# A rule\n",
      "empty-list": "---\npaths: []\n---\n\n# A rule\n",
      "empty-value": "---\npaths:\n---\n\n# A rule\n",
      "not-a-list": '---\npaths: "src/**"\n---\n\n# A rule\n',
    };
    for (const [name, text] of Object.entries(cases)) {
      const root = repo({
        "AGENTS.md": naming(name),
        "src/a.js": "",
        [rulePath(name)]: text,
      });
      assert.deepEqual(check(root), [noPaths(name)], name);
    }
  });

  it("AC-4: a glob that matches no tracked file is reported", () => {
    const root = repo(
      {
        "AGENTS.md": naming("demo"),
        "src/a.js": "",
        [rulePath("demo")]: rule("src/**", "docs/*.md", "scratch/**"),
      },
      { "scratch/untracked.js": "" },
    );
    assert.deepEqual(
      check(root).sort(),
      [noMatch("demo", "docs/*.md"), noMatch("demo", "scratch/**")].sort(),
    );
  });

  it("AC-4: a rule file that AGENTS.md never names is reported", () => {
    const root = repo({
      "AGENTS.md": naming("other"),
      "src/a.js": "",
      [rulePath("other")]: rule("src/**"),
      [rulePath("demo")]: rule("src/**"),
    });
    assert.deepEqual(check(root), [unnamed("demo")]);
  });

  it("AC-4: several problems give one message each", () => {
    const root = repo({
      "AGENTS.md": agentsMd(100000),
      "src/a.js": "",
      [rulePath("bare")]: "# A rule\n",
      [rulePath("globs")]: rule("gone/**", "src/*.ts"),
    });
    assert.deepEqual(
      check(root).sort(),
      [
        noPaths("bare"),
        unnamed("bare"),
        noMatch("globs", "gone/**"),
        noMatch("globs", "src/*.ts"),
        unnamed("globs"),
      ].sort(),
    );
  });

  it("AC-4: a valid rule file, or no rules directory, gives nothing", () => {
    const files = {
      "AGENTS.md": naming("demo"),
      ".claude/hooks/run.sh": "",
      "harness/hooks-guard.test.js": "",
      "scripts/deep/er/pr-queue.mjs": "",
    };
    const globs = [
      ".claude/hooks/**",
      "harness/{hooks,guardrails}*.test.js",
      "**/pr-queue.{mjs,cjs}",
    ];
    const run = (...extra) =>
      check(repo({ ...files, [rulePath("demo")]: rule(...globs, ...extra) }));
    // The control shows the file is checked, so the empty result means valid.
    assert.deepEqual(run("gone/**"), [noMatch("demo", "gone/**")]);
    assert.deepEqual(run(), []);
    // No .claude/rules/ and no git repository: nothing to list or report.
    assert.deepEqual(check(project({ "AGENTS.md": agentsMd(100000) })), []);
  });

  it("AC-4: Hooks and Guardrails name their rule files, under the 26500 cap", () => {
    const text = readText("AGENTS.md");
    for (const [heading, name] of [
      ["Hooks", "hooks"],
      ["Guardrails", "guardrails"],
    ]) {
      assert.ok(
        section(text, heading).includes(`\`${rulePath(name)}\``),
        `${heading} does not name ${rulePath(name)}`,
      );
    }
    const cap = readLimit(text, "AGENTS.md size");
    assert.ok(cap <= 26500, `AGENTS.md size row is ${cap}`);
    assert.deepEqual(check(repoRoot), []);
  });

  it("AC-6: Pull requests, Deploy and Connected tools point to their detail, under the 22000 cap", () => {
    const text = readText("AGENTS.md");
    for (const [heading, file] of [
      ["Pull requests", rulePath("pr")],
      ["Deploy", rulePath("deploy")],
      ["Connected tools", "docs/setup.md"],
    ]) {
      assert.ok(
        section(text, heading).includes(`\`${file}\``),
        `${heading} does not name ${file}`,
      );
    }
    const deploy = section(text, "Deploy").replace(/\s+/g, " ");
    assert.match(deploy, /merging deploys/i);
    assert.match(deploy, /agents never [^.]*touch the cluster/i);
    const cap = readLimit(text, "AGENTS.md size");
    assert.ok(cap <= 22000, `AGENTS.md size row is ${cap}`);
    assert.deepEqual(check(repoRoot), []);
  });

  it("AC-7: AGENTS.md is under 200 lines and the 18000 cap, with no problems", () => {
    const text = readText("AGENTS.md");
    const cap = readLimit(text, "AGENTS.md size");
    assert.ok(cap <= 18000, `AGENTS.md size row is ${cap}`);
    const lines = text.trimEnd().split("\n").length;
    assert.ok(lines < 200, `AGENTS.md has ${lines} lines`);
    assert.deepEqual(check(repoRoot), []);
  });
});
