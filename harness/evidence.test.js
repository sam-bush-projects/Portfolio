const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const helpers = require("./helpers");
const { repoRoot, readText, exists, section, readLimit } = helpers;

const good = () => readText("test-support/fixtures/evidence/good.md");
const limitName = "Trend source max age";
const limits = `## Limits

| Limit | Value | Where set |
| --- | --- | --- |
| ${limitName} | 12 | x |
`;

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

// Required per call, so that each test fails on its own.
const checker = () => require("./spec-evidence");

function check(markdown, agentsMd = limits, slug = "good") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evidence-"));
  temps.push(dir);
  fs.writeFileSync(path.join(dir, `${slug}.md`), markdown);
  return checker().checkSpecEvidence(dir, agentsMd);
}

function edit(text, from, to) {
  const copy = text.replace(from, to);
  assert.notEqual(copy, text, `the edit ${from} changed nothing`);
  return copy;
}

/** The good spec without question 1's table. */
const noTable = () => edit(good(), /(?:^ +\|.*\n)+/m, "");
/** A spec with no evidence-date and only `body` under Open questions. */
const asked = (body) => `---\n---\n\n## Open questions\n\n${body}\n`;
const dated = (body) =>
  asked(body).replace("---\n", "---\nevidence-date: 2026-12-26\n");
const all = /^[^]*$/;

const q1 = 'good: open question 1 row "A. Twelve months"';
const q2 = "good: open question 2";
const missing = ["good: open question 1 has no options table"];
const tooOld = (months) => [
  `${q1} trend source dated 2025-11 is older than ${months} months before evidence-date`,
];
const noSource = (row, label) => [`${row} (${label}) has no source`];
const badBasis = (label) => [
  `good: open question 1 row "B. Six months" has unknown basis "${label}"`,
];
const recommended = (found) => [
  `${q2} needs exactly one (recommended) row, found ${found}`,
];
const noDate = ["good: frontmatter has no evidence-date"];

// [test name, edit of the good spec, replacement, expected messages]
const basisCell = /(B\. Six months\s*\|\s*)judgment/;
// prettier-ignore
const cases = [
  ["AC-1: another table header", "| Basis ", "| Why ", missing],
  ["AC-1: None open. needs no date", all, asked("None open."), []],
  ["AC-1: - None open. needs no date", all, asked("- None open."), []],
  ["AC-1: None open. below the guide text", all, asked("Say what it rests on.\n\nNone open."), []],
  ["AC-1: a numbered question", all, dated("1. Which cap?"), missing],
  ["AC-1: a starred question", all, dated("* Which cap?"), missing],
  ["AC-1: a plain-text question", all, dated("Which cap?"), missing],
  ["AC-2: no recommended row", "Measured (recommended)", "Measured", recommended(0)],
  ["AC-2: two recommended rows", "Vendor default", "Vendor default (recommended)", recommended(2)],
  ["AC-2: an unknown basis", basisCell, "$1opinion", badBasis("opinion")],
  ["AC-2: an empty basis", basisCell, "$1", badBasis("")],
  ["AC-2: practice with no link", "https://example.com/docs/limits", "The docs", noSource(`${q2} row "B. Vendor default"`, "practice")],
  ["AC-2: data with no backticks", /`grep.*-l`/, "grep", noSource(`${q2} row "A. Measured"`, "data")],
  ["AC-2: trend with no link", /https:\S+radar /, "", noSource(q1, "trend")],
  ["AC-2: trend with no date", " (2025-12)", "", noSource(q1, "trend")],
  ["AC-2: no evidence-date", "evidence-date: 2026-12-26\n", "", noDate],
  ["AC-2: a malformed evidence-date", "date: 2026-12-26", "date: YYYY-MM-DD", noDate],
  ["AC-3: a trend source 13 months old", "(2025-12)", "(2025-11)", tooOld(12)],
  ["AC-3: the older of two dates", "(2025-12)", "(2026-04, 2025-11)", tooOld(12)],
  ["AC-3: a date inside a command", "(2025-12)", "(2025-12), `x --since 2020-01-01`", []],
];

describe("evidence-based-recommendations", () => {
  for (const [name, from, to, expected] of cases) {
    it(name, () => {
      assert.deepEqual(check(edit(good(), from, to)), expected);
    });
  }

  it("AC-1: a question with no table is an error, the good spec is not", () => {
    assert.deepEqual(check(noTable()), missing);
    assert.deepEqual(check(good()), []);
  });

  it("AC-1: the repo's specs pass, and only named specs are exempt", () => {
    const { checkSpecEvidence, LEGACY_NO_EVIDENCE } = checker();
    assert.ok(LEGACY_NO_EVIDENCE.includes("agent-commits"));
    assert.ok(!LEGACY_NO_EVIDENCE.includes("evidence-based-recommendations"));
    for (const slug of LEGACY_NO_EVIDENCE)
      assert.ok(exists(`docs/specs/${slug}.md`), `no exempt spec ${slug}`);
    assert.deepEqual(check(noTable(), limits, "agent-commits"), []);
    const specs = path.join(repoRoot, "docs/specs");
    assert.deepEqual(checkSpecEvidence(specs, readText("AGENTS.md")), []);
  });

  it("AC-3: exactly 12 months passes, and fails at a limit of 11", () => {
    assert.deepEqual(check(good()), []);
    assert.deepEqual(check(good(), edit(limits, "| 12 ", "| 11 ")), [
      `${q1} trend source dated 2025-12 is older than 11 months before evidence-date`,
    ]);
  });

  it("AC-3: with no Limits row, that is the only error", () => {
    assert.deepEqual(check(noTable(), "## Limits\n"), [
      `evidence: AGENTS.md Limits has no "${limitName}" row`,
    ]);
  });

  it("AC-4: the evidence doc defines the labels and the template asks", () => {
    const doc = readText("docs/evidence.md");
    for (const label of ["data", "practice", "trend", "judgment"])
      assert.match(doc, new RegExp(`^[|-]\\s*\\**\`${label}\``, "m"));
    const template = readText("docs/specs/_template.md");
    assert.ok("evidence-date" in helpers.frontmatter(template));
    assert.match(
      section(template, "Open questions").replace(/ +/g, " "),
      /\| Option \| Basis \| Evidence \| Source \|/,
    );
  });

  it("AC-4: AGENTS.md links the evidence doc and holds the age limit", () => {
    const agents = readText("AGENTS.md");
    assert.match(section(agents, "Conventions"), /\]\(docs\/evidence\.md\)/);
    assert.equal(readLimit(agents, limitName), 12);
  });
});
