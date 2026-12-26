const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { exists, readText, readLimit, section, repoRoot } = require("./helpers");
const { checkContextBudget } = require("./context-budget");

const FRONT = "---\nspec: docs/specs/demo.md\n---\n";
const SECTIONS = {
  Plan: "Reviewed 2026-12-26 by the main session.",
  Slices:
    "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | not started | | |",
  "Next session": "Start line: `Build slice 1 of docs/specs/demo.md`.",
};
const SPEC =
  "---\nstatus: approved\n---\n\n## Slices\n\n| # | ACs |\n| - | - |\n| 1 | AC-1 |\n";

function handoff(front = FRONT, omit) {
  const body = Object.entries(SECTIONS)
    .filter(([name]) => name !== omit)
    .map(([name, text]) => `## ${name}\n\n${text}\n`);
  return `${front}\n# demo: handoff\n\n${body.join("\n")}`;
}

/** Runs checkHandoffs on a temp project holding `files`, then removes it. */
function check(files) {
  const { checkHandoffs } = require("./handoffs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "handoffs-"));
  try {
    for (const [file, text] of Object.entries(files)) {
      const full = path.join(root, file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
    }
    return checkHandoffs(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const project = (text) =>
  check({ "docs/specs/demo.md": SPEC, "docs/handoffs/demo.md": text });

describe("session-per-slice", () => {
  it("AC-1: the repo's handoffs pass, and each broken handoff gives one message", () => {
    assert.ok(exists("docs/handoffs/_template.md"));
    assert.ok(exists("docs/handoffs/session-per-slice.md"));
    const { checkHandoffs } = require("./handoffs");
    assert.deepEqual(checkHandoffs(repoRoot), []);

    const broken = [
      [handoff(""), /frontmatter/i],
      [handoff("---\ntitle: demo\n---\n"), /spec/],
      [handoff(FRONT.replace("demo.md", "gone.md")), /docs\/specs\/gone\.md/],
      ...Object.keys(SECTIONS).map((name) => [
        handoff(FRONT, name),
        new RegExp(name),
      ]),
    ];
    for (const [text, problem] of broken) {
      const errors = project(text);
      assert.equal(errors.length, 1, `${problem}: ${errors.join("; ")}`);
      assert.match(errors[0], /^handoffs: docs\/handoffs\/demo\.md: \S/);
      assert.match(errors[0], problem);
    }

    assert.deepEqual(project(handoff()), []);
    assert.deepEqual(check({ "docs/specs/demo.md": SPEC }), []);
    assert.deepEqual(check({ "docs/handoffs/_template.md": "# none\n" }), []);
  });

  it("AC-2: implement-spec plans once, keeps the handoff before review and ends; the planner takes every slice", () => {
    const planner = readText(".claude/agents/planner.md");
    assert.match(section(planner, "Inputs"), /\b(every|all)\b[^.\n]*slices?/i);

    const skill = readText(".claude/skills/implement-spec/SKILL.md");
    const text = section(skill, "Steps");
    const steps = text.split(/^(?=\d+\. )/m);
    for (const fact of [
      /docs\/handoffs\/<slug>\.md/,
      /\b(without|not|don't|never|skip\w*)\b[^.\n]{0,40}(`planner`|\bplan\w* again\b)/i,
      /partly[- ]built/i,
      /`merged`/,
      /`in progress`/,
      /\bend\w*\s+the\s+session\b/i,
    ]) {
      assert.match(text, fact);
    }

    const planReview = steps.findIndex((s) => /Review the plan/i.test(s));
    const written = steps.findIndex((s) =>
      /\bwrit(e|es)\b[^.\n]{0,80}\bhandoff\b/i.test(s),
    );
    assert.ok(planReview >= 0, "a step reviews the plan");
    assert.ok(written >= planReview, "handoff written after the plan review");

    const review = steps.findIndex((s) => /\bRun `reviewer`/.test(s));
    const update = steps.findIndex((s) =>
      [/`in review`/, /\bbranch\b/, /Next session/].every((f) => f.test(s)),
    );
    assert.ok(review >= 0, "a step runs the reviewer");
    assert.ok(
      update >= 0 && update < review,
      "a step before `reviewer` sets `in review`, the branch and Next session",
    );

    assert.match(section(skill, "Never"), /second slice in the same session/i);
  });

  it("AC-3: AGENTS.md has Sessions and a handoffs/ entry, within its 18000 budget", () => {
    const agents = readText("AGENTS.md");
    const sessions = section(agents, "Sessions");
    assert.ok(sessions, "AGENTS.md has a `## Sessions` section");
    for (const fact of [
      /one\s+session\s+per\s+task\s+or\s+slice/i,
      /building\s+session\s+ends\s+(at|with)\s+a\s+handoff/i,
      /\b(not|never|isn't)\s+(\w+\s+)?review\w*\s+(\w+\s+){0,2}again/i,
      /\bPR\s+is\s+open/i,
      /summari[sz]ed|compaction/i,
      /half\s+(the|its)\s+(context\s+)?window/i,
      /one\s+(git\s+)?worktree\s+per\s+(agent\s+)?session/i,
    ]) {
      assert.match(sessions, fact);
    }
    assert.match(section(agents, "Architecture"), /\bhandoffs\//);
    assert.equal(readLimit(agents, "AGENTS.md size"), 18000);
    assert.deepEqual(checkContextBudget(repoRoot), []);
  });
});
