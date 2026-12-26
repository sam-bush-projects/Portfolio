// Spec: docs/specs/model-selection.md
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const h = require("./helpers");

// Required per test, so each one fails on its own while the checker is missing.
const checkModels = (root) => require("./models").checkModels(root);

/** A temp project holding `files` (relative path to text), removed after `t`. */
function fakeRoot(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "models-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

/** A models.md with one Agents row per `[runs, model, effort]`. */
const modelsMd = (rows, checked = "Checked: 2026-12-26") =>
  `# Models\n\n${checked}\n\n## Agents\n\n| Runs | Model | Effort | Why |\n| --- | --- | --- | --- |\n` +
  rows.map(([r, m, e]) => `| \`${r}\` | ${m} | ${e} | because |\n`).join("");

const agent = (name, model, effort) =>
  `---\nname: ${name}\nmodel: ${model}\n${effort ? `effort: ${effort}\n` : ""}---\n\n# ${name}\n`;

const workflow = (args) =>
  `on: [push]\njobs:\n  call:\n    uses: ./.github/workflows/other.yml\n  demo:\n    runs-on: ubuntu-latest\n` +
  `    steps:\n      - uses: anthropics/claude-code-action@v1\n        with:\n` +
  `          claude_args: >-\n            --max-turns 5\n            ${args}\n`;

/** `[name, ...cells]` for each row of a table in docs/models.md. */
const rows = (heading, keys) =>
  h
    .table(h.section(h.readText("docs/models.md"), heading) ?? "")
    .map((row) => keys.map((key) => row[key]?.replaceAll("`", "")));

describe("model-selection", () => {
  it("AC-1: the repo passes, and docs/models.md has Checked:, both tables and the seven Agents rows", () => {
    assert.deepEqual(checkModels(h.repoRoot), []);
    assert.match(h.readText("docs/models.md"), /^Checked: \d{4}-\d{2}-\d{2}$/m);
    assert.deepEqual(rows("Agents", ["Runs", "Model", "Effort"]), [
      ["planner", "opus", "medium"],
      ["test-writer", "sonnet", "medium"],
      ["implementer", "sonnet", "medium"],
      ["refactorer", "sonnet", "medium"],
      ["reviewer", "opus", "high"],
      [".github/workflows/ai-review.yml", "opus", "high"],
      [".github/workflows/conflict-autofix.yml", "sonnet", "medium"],
    ]);
    assert.deepEqual(rows("Sessions", ["Session", "Model"]), [
      ["Write or amend a spec, run a retro", "opus"],
      ["Build a slice (implement-spec)", "opus"],
      [
        "Fix one red CI check, do a port that needs no spec, record a result, small doc fix",
        "sonnet",
      ],
      ["A bug nobody has explained yet", "opus"],
    ]);
  });

  it("AC-2: every drift in a copy is reported, naming the file or row", (t) => {
    const table = [
      ["planner", "claude-opus-5-6", "medium"],
      ["test-writer", "sonnet", "hihg"],
      ["implementer", "sonnet", "medium"],
      ["reviewer", "opus", "high"],
      ["ghost", "opus", "high"],
    ];
    const root = fakeRoot(t, {
      "docs/models.md": modelsMd(table, ""),
      ".claude/agents/planner.md": agent("planner", "opus", "medium"),
      ".claude/agents/test-writer.md": agent("test-writer", "sonnet", "medium"),
      ".claude/agents/implementer.md": agent("implementer", "opus", "medium"),
      ".claude/agents/reviewer.md": agent("reviewer", "opus"),
      ".claude/agents/scout.md": agent("scout", "haiku", "low"),
    });

    assert.deepEqual(
      checkModels(root).sort(),
      [
        "docs/models.md: no Checked: YYYY-MM-DD line",
        'docs/models.md: planner: model "claude-opus-5-6" is not opus, sonnet or haiku',
        'docs/models.md: test-writer: effort "hihg" is not low, medium, high, xhigh or max',
        "docs/models.md: ghost: file not found",
        'implementer.md: model "opus" differs from docs/models.md ("sonnet")',
        'reviewer.md: effort "none" differs from docs/models.md ("high")',
        "scout.md: no row in docs/models.md",
      ].sort(),
    );
  });

  it("AC-3: a claude-code-action workflow must match its row; matching flags pass", (t) => {
    const file = ".github/workflows/demo.yml";
    const listed = modelsMd([[file, "opus", "high"]]);
    const check = (args, doc = listed) =>
      checkModels(
        fakeRoot(t, { "docs/models.md": doc, [file]: workflow(args) }),
      );
    const differs = (field, found, expected) =>
      `${file}: ${field} "${found}" differs from docs/models.md ("${expected}")`;

    assert.deepEqual(check("--effort high"), [
      differs("model", "none", "opus"),
    ]);
    assert.deepEqual(check("--model sonnet --effort high"), [
      differs("model", "sonnet", "opus"),
    ]);
    assert.deepEqual(check("--model opus --effort low"), [
      differs("effort", "low", "high"),
    ]);
    assert.deepEqual(check("--model opus --effort high", modelsMd([])), [
      `${file}: no row in docs/models.md`,
    ]);
    assert.deepEqual(check("--model opus --effort high"), []);
    assert.deepEqual(check("--model=opus --effort=high"), []);
    // A flag inside a quoted argument is text, not a flag.
    assert.deepEqual(
      check(
        "--model opus --effort high --append-system-prompt 'not --model haiku'",
      ),
      [],
    );
  });

  it("AC-4: AGENTS.md Subagents links docs/models.md, and its Rules have the one exception", () => {
    const subagents = h.section(h.readText("AGENTS.md"), "Subagents") ?? "";
    assert.ok(subagents.includes("](docs/models.md)"), "links docs/models.md");
    assert.match(subagents, /model and effort[^.]*pass neither otherwise/i);

    const rules = h.section(h.readText("docs/models.md"), "Rules") ?? "";
    assert.equal(rules.split("model: opus").length - 1, 1, "one exception");
    const bullet = rules
      .split(/^(?=- )/m)
      .find((item) => item.includes("model: opus"));
    for (const part of [/implementer/, /test-writer/, /blocking findings/]) {
      assert.match(bullet ?? "", part);
    }
  });
});
