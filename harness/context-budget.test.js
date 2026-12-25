const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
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
});
