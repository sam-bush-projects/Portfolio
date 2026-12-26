// Spec: docs/specs/refactor-step.md
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const h = require("./helpers");
const { runHook, toolCall } = require("./hook-run");

const ORDER = "planner test-writer implementer refactorer reviewer".split(" ");
const AGENT_FILE = ".claude/agents/refactorer.md";

/** A lower-cased `## ` section of refactorer.md. */
function part(heading) {
  assert.ok(h.exists(AGENT_FILE), `${AGENT_FILE} is missing`);
  return (h.section(h.readText(AGENT_FILE), heading) ?? "").toLowerCase();
}

/** Numbered items of a Markdown section, each with its continuation lines. */
const numbered = (text) =>
  text.split(/^(?=\d+\. )/m).filter((item) => /^\d+\. /.test(item));

const matchAll = (text, patterns, where) => {
  for (const pattern of patterns) assert.match(text, pattern, where);
};

const edit = (file, agent) =>
  runHook(
    "agent-scope",
    toolCall("Edit", { file_path: file }, { agent_type: agent }),
  );

describe("refactor-step", () => {
  it("AC-1: five agent files; refactorer's frontmatter, Limits row and place in order", () => {
    const files = fs.readdirSync(path.join(h.repoRoot, ".claude/agents"));
    assert.deepEqual(
      files.filter((f) => f.endsWith(".md")).sort(),
      ORDER.map((name) => `${name}.md`).sort(),
    );

    const meta = h.frontmatter(h.readText(AGENT_FILE));
    assert.deepEqual(
      String(meta.tools)
        .split(",")
        .map((t) => t.trim())
        .sort(),
      "Bash Edit Glob Grep Read Write".split(" "),
    );
    assert.equal(meta.model, "sonnet");
    assert.equal(meta.maxTurns, 30);

    const agentsMd = h.readText("AGENTS.md");
    const row = h
      .table(h.section(agentsMd, "Limits") ?? "")
      .find((r) => r["Where set"].includes(AGENT_FILE));
    assert.ok(row, `AGENTS.md Limits has no row set in ${AGENT_FILE}`);
    assert.match(row.Limit, /`refactorer`/);
    assert.equal(row.Value, "30");

    const listed = numbered(h.section(agentsMd, "Subagents") ?? "").map(
      (item) => /^\d+\. `([a-z-]+)`/.exec(item)?.[1],
    );
    assert.deepEqual(listed, ORDER);
  });

  it("AC-2: refactorer.md states its inputs, steps and limits", () => {
    const inputs = part("Inputs");
    matchAll(
      inputs,
      [/spec path/, /\bslice\b/, /base ref/, /\b(no|not|never)\b[^.]*\bplan\b/],
      "Inputs",
    );

    const steps = part("Steps");
    const first = numbered(steps).find((s) => s.includes("npm run check"));
    assert.match(first ?? "", /pass/, "Steps start from a passing check");
    assert.ok(
      steps.indexOf("npm run check") < steps.search(/\breuse\b/),
      "the passing check comes before the cleanup",
    );
    matchAll(
      steps,
      [/\breuse\b/, /\bsimplif/, /\befficien/, /\blevel\b/],
      "Steps",
    );
    assert.ok(
      numbered(steps).some((s) =>
        /\b(undo|revert)\b[^.]*\btest\b[^.]*\bred\b/.test(s),
      ),
      "Steps undo a change that turns a test red",
    );

    matchAll(
      part("Never"),
      [
        /\btests?\b/,
        /\bfixtures?\b/,
        /\bspecs?\b/,
        /acceptance criteria/,
        /behaviou?r/,
        /dependenc/,
        /backend\/db\//,
        /(outside|not (already )?in|other than)[^\n]*\bdiff\b/,
      ],
      "Never",
    );
  });

  it("AC-3: agent-scope holds the refactorer to source files", () => {
    for (const file of ["frontend/src/App.tsx", "scripts/check.mjs"]) {
      const result = edit(file, "refactorer");
      assert.equal(result.status, 0, `${file}: ${result.stderr}`);
    }
    assert.equal(edit("package.json", "implementer").status, 0);

    // [path given to the hook, path stderr must name]
    const denied = [
      "harness/agents.test.js",
      "playwright/smoke.spec.ts",
      "test-support/clean-env.cjs",
      "docs/specs/refactor-step.md",
      "package.json",
      "frontend/package.json",
      "package-lock.json",
      "backend/db/seed.sql",
    ].map((file) => [file, file]);
    denied.push(["scripts/../backend/db/seed.sql", "backend/db/seed.sql"]);
    denied.push(["../outside.js", "../outside.js"]);
    for (const [file, named] of denied) {
      const { status, stderr } = edit(file, "refactorer");
      assert.equal(status, 2, `${file} must be denied`);
      assert.ok(stderr.includes("refactorer"), `${file}: ${stderr}`);
      assert.ok(stderr.includes(named), `${file}: ${stderr}`);
    }
  });

  it("AC-4: implement-spec runs the refactorer between implementer and reviewer, and can undo it", () => {
    const skill = h.readText(".claude/skills/implement-spec/SKILL.md");
    const steps = numbered(h.section(skill, "Steps") ?? "");
    const at = ORDER.map((name) =>
      steps.findIndex((s) =>
        new RegExp(`\\brun (the )?\`${name}\``, "i").test(s),
      ),
    );
    assert.ok(!at.includes(-1), `a step runs each of ${ORDER.join(", ")}`);
    assert.deepEqual(
      at,
      at.toSorted((a, b) => a - b),
      "agents out of order",
    );

    const block = steps[at[3]].toLowerCase();
    matchAll(
      block,
      [
        /\bonce\b[^.]*\bslice\b/,
        /\bonly the spec path, the slice and the base ref\b/,
        /\bno plan\b/,
        /skip[^.]*\bno source\b|\bno source\b[^.]*skip/,
        /^ +- before it, copy\b.*git status --short -uall/m,
        /^ +- after it, compare\b.*npm run check/m,
        /^ +- if the check\b.*\btest, fixture, spec\b.*\boutside the slice\b.*maxturns.*\bundo the refactor\b.*\bgo on to the review\b/m,
      ],
      "the refactorer step",
    );

    const stop = h.section(skill, "Stop and report if") ?? "";
    const turns = stop.split("\n").find((l) => l.includes("maxTurns"));
    assert.match(turns ?? "", /refactorer/, "maxTurns stop must except it");
  });

  it("AC-8: implement-spec runs refactor:check around the refactorer, and undoes on a non-zero exit", () => {
    const skill = h.readText(".claude/skills/implement-spec/SKILL.md");
    const block = numbered(h.section(skill, "Steps") ?? "").find((s) =>
      /\brun `refactorer`/i.test(s),
    );
    matchAll(
      block ?? "",
      [
        /^ +- Before it,.*`npm run refactor:check -- --start`/m,
        /^ +- After it,.*`npm run refactor:check -- <tree>`/m,
        /^ +- If .*(non-zero|not 0\b).*\bundo the refactor\b/im,
      ],
      "the refactorer step",
    );
    assert.equal(
      h.readJson("package.json").scripts["refactor:check"],
      "node scripts/refactor-check.mjs",
    );
  });
});
