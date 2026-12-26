const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  repoRoot,
  readText,
  frontmatter,
  h2Headings,
  section,
  table,
} = require("./helpers");

const AGENTS_DIR = ".claude/agents";
const EXPECTED = [
  "implementer",
  "planner",
  "refactorer",
  "reviewer",
  "test-writer",
];
const READ_ONLY = ["planner", "reviewer"];
const WRITE_TOOLS = ["Edit", "Write", "NotebookEdit"];
const SPAWN_TOOLS = ["Agent", "Task"];
const MODELS = ["opus", "sonnet", "haiku", "inherit"];
const BODY_SECTIONS = [
  "Inputs",
  "Steps",
  "Never",
  "Stop and report if",
  "Report",
];

function agentFiles() {
  const dir = path.join(repoRoot, AGENTS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .sort();
}

/** {name, file, meta, body, tools[]} for every agent file. */
function agents() {
  return agentFiles().map((file) => {
    const text = readText(`${AGENTS_DIR}/${file}`);
    const meta = frontmatter(text);
    const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
    const tools = String(meta.tools ?? "")
      .split(",")
      .map((tool) => tool.trim())
      .filter(Boolean);
    return { name: file.replace(/\.md$/, ""), file, meta, body, tools };
  });
}

function agent(name) {
  const found = agents().find((a) => a.name === name);
  assert.ok(found, `${AGENTS_DIR}/${name}.md is missing`);
  return found;
}

describe("subagents", () => {
  it("AC-1: exactly five agent files, each with valid frontmatter", () => {
    assert.deepEqual(
      agentFiles(),
      EXPECTED.map((name) => `${name}.md`),
      `${AGENTS_DIR}/ must hold exactly these agents`,
    );
    for (const { name, file, meta } of agents()) {
      const where = `${AGENTS_DIR}/${file}`;
      assert.equal(meta.name, name, `${where}: name must equal the file name`);
      assert.ok(
        typeof meta.description === "string" && meta.description.trim(),
        `${where}: description is missing`,
      );
      assert.ok(
        typeof meta.tools === "string" && meta.tools.trim(),
        `${where}: tools is missing`,
      );
      assert.ok(
        MODELS.includes(meta.model),
        `${where}: model must be one of ${MODELS.join(", ")}`,
      );
      assert.ok(
        Number.isInteger(meta.maxTurns) &&
          meta.maxTurns >= 1 &&
          meta.maxTurns <= 100,
        `${where}: maxTurns must be an integer from 1 to 100`,
      );
    }
  });

  it("AC-2: planner and reviewer are read-only; planner has no Bash", () => {
    for (const name of READ_ONLY) {
      const { tools } = agent(name);
      for (const tool of WRITE_TOOLS) {
        assert.ok(!tools.includes(tool), `${name} must not have ${tool}`);
      }
    }
    assert.ok(
      !agent("planner").tools.includes("Bash"),
      "planner must not have Bash",
    );
  });

  it("AC-3: no agent can start another agent", () => {
    assert.ok(agents().length > 0, "no agent files found");
    for (const { name, tools } of agents()) {
      for (const tool of SPAWN_TOOLS) {
        assert.ok(!tools.includes(tool), `${name} must not have ${tool}`);
      }
    }
  });

  it("AC-4: every agent body has the required sections in order", () => {
    assert.ok(agents().length > 0, "no agent files found");
    for (const { file, body } of agents()) {
      const headings = h2Headings(body).filter((h) =>
        BODY_SECTIONS.includes(h),
      );
      assert.deepEqual(
        headings,
        BODY_SECTIONS,
        `${AGENTS_DIR}/${file} needs ## ${BODY_SECTIONS.join(", ## ")} in that order`,
      );
    }
  });

  it("AC-5: implementer never edits tests; reviewer gets only spec and base ref", () => {
    const implementer = agent("implementer").body;
    const never = section(implementer, "Never") ?? "";
    for (const word of [/tests?/i, /fixtures?/i, /acceptance criteria/i]) {
      assert.match(never, word, `implementer Never must mention ${word}`);
    }
    const stop = section(implementer, "Stop and report if") ?? "";
    assert.match(
      stop,
      /test[^\n]*wrong/i,
      "implementer must stop on a test it believes is wrong",
    );

    const inputs = section(agent("reviewer").body, "Inputs") ?? "";
    assert.match(inputs, /spec/i, "reviewer Inputs must name the spec path");
    assert.match(inputs, /base ref/i, "reviewer Inputs must name the base ref");
    for (const word of [/summary/i, /plan/i, /reasoning/i]) {
      assert.match(
        inputs,
        word,
        `reviewer Inputs must say it gets no ${word.source}`,
      );
    }
  });

  it("AC-6: AGENTS.md Limits match each agent's maxTurns; Subagents section is live", () => {
    const agentsMd = readText("AGENTS.md");
    const rows = table(section(agentsMd, "Limits") ?? "");
    for (const { name, file, meta } of agents()) {
      const row = rows.find((r) =>
        (r["Where set"] ?? "").includes(`${AGENTS_DIR}/${file}`),
      );
      assert.ok(
        row,
        `AGENTS.md Limits has no row set in ${AGENTS_DIR}/${file}`,
      );
      assert.equal(
        row.Value,
        String(meta.maxTurns),
        `AGENTS.md Limits says ${row.Value} for ${name}, the agent file says ${meta.maxTurns}`,
      );
    }
    const rounds = rows.find((r) => /review rounds/i.test(r.Limit ?? ""));
    assert.ok(rounds, "AGENTS.md Limits has no review-rounds row");
    assert.equal(rounds.Value, "2");

    const subagents = section(agentsMd, "Subagents") ?? "";
    assert.doesNotMatch(subagents, /Planned/, "Subagents still says Planned");
    for (const name of EXPECTED) {
      assert.match(
        subagents,
        new RegExp(`\`${name}\``),
        `Subagents must name \`${name}\``,
      );
    }
  });
  it("AC-8: test-pyramid is implemented with AC-18 recorded", () => {
    const text = readText("docs/specs/test-pyramid.md");
    assert.equal(frontmatter(text).status, "implemented");
    const row = table(section(text, "Results") ?? "").find((r) =>
      /AC-18/.test(r.AC ?? ""),
    );
    assert.ok(row, "test-pyramid Results has no AC-18 row");
    assert.match(row.Result, /✅/, "AC-18 result is not recorded as passing");
  });
});
