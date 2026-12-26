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

const flat = (text) => text.replace(/\s+/g, " ");
const tableHeader = /\| Option \| Basis \| Evidence \| Source \|/;
const reviewer = () => readText(".claude/agents/reviewer.md");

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
  ["AC-1: a question above - None open.", all, dated("Which cap?\n\n- None open."), missing],
  ["AC-1: a question above a line that starts with None", all, dated("Which cap?\n\nNone of these is decided."), missing],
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

// Each may be a question, so "None open." below it doesn't hide it.
const hidden = [
  "1. Which cap",
  "2) Which cap",
  "* Which cap",
  "+ Which cap",
  "Guide text.\n\n  - Which cap",
  "### Which cap",
  "| Option | Basis |",
  "|Option|Basis|",
  "Which cap?",
  "**Which cap?**",
  "**Cap value.** Default: A.",
];

describe("evidence-based-recommendations", () => {
  for (const [name, from, to, expected] of cases) {
    it(name, () => {
      assert.deepEqual(check(edit(good(), from, to)), expected);
    });
  }

  for (const body of hidden) {
    it(`AC-1: None open. doesn't hide ${JSON.stringify(body)}`, () => {
      assert.deepEqual(check(dated(`${body}\n\nNone open.`)), missing);
    });
  }

  it("AC-1: None open except the cap. is not None open.", () => {
    const body = "Guide text.\n\nNone open except the cap.";
    assert.deepEqual(check(dated(body)), missing);
  });

  it("AC-1: the template's guide text passes only with None open. below it", () => {
    const template = readText("docs/specs/_template.md");
    const [guide] = section(template, "Open questions").split(/^- /m);
    assert.match(guide, /None open\./);
    assert.deepEqual(check(asked(`${guide.trim()}\n\nNone open.`)), []);
    assert.deepEqual(check(dated(guide.trim())), missing);
  });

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
      tableHeader,
    );
  });

  it("AC-4: AGENTS.md links the evidence doc and holds the age limit", () => {
    const agents = readText("AGENTS.md");
    assert.match(section(agents, "Conventions"), /\]\(docs\/evidence\.md\)/);
    assert.equal(readLimit(agents, limitName), 12);
  });

  const judgmentOnly = /recommended option is `judgment` only/;
  // prettier-ignore
  const asks = [
    ["AC-5: write-spec shows the options table, in its report too", ".claude/skills/write-spec/SKILL.md", ["Steps", "Report"]],
    ["AC-5: implement-spec shows the options table", ".claude/skills/implement-spec/SKILL.md", ["Steps"]],
    ["AC-5: planner shows the options table", ".claude/agents/planner.md", ["Steps"]],
  ];
  for (const [name, file, headings] of asks) {
    it(name, () => {
      const [steps, ...report] = headings.map((h) =>
        flat(section(readText(file), h)),
      );
      assert.match(steps, /options (in )?the table from `docs\/evidence\.md`/);
      assert.match(
        steps,
        new RegExp(`${judgmentOnly.source}, say \`[^\`]*it is judgment`),
      );
      for (const part of report) {
        assert.match(part, /\boptions table\b/);
        assert.match(part, /it is judgment/);
        assert.match(part, judgmentOnly);
      }
    });
  }

  it("AC-5: the planner's report has the table under its questions", () => {
    const report = section(readText(".claude/agents/planner.md"), "Report");
    const [, questions] = report.split("Questions for the main session:");
    assert.match(flat(questions.split("```")[0]), tableHeader);
  });

  it("AC-6: the reviewer's blocking and should-fix lines name a Basis", () => {
    const lines = section(reviewer(), "Report").split("\n");
    const at = (heading) => {
      const i = lines.findIndex((line) => line.startsWith(heading));
      assert.notEqual(i, -1, `no line starts with ${heading}`);
      return i;
    };
    at("Nit:");
    for (const heading of ["Blocking:", "Should-fix:"])
      assert.match(lines[at(heading) + 1], /^\s*- .*Basis:/, heading);
  });

  it("AC-6: one reviewer step makes a new option's bad source Should-fix", () => {
    const steps = section(reviewer(), "Steps").split(/^(?=\d+\. )/m);
    const named = steps.filter((step) => step.includes("docs/evidence.md"));
    assert.equal(named.length, 1, "one step names docs/evidence.md");
    const step = flat(named[0]);
    assert.match(step, /\bnew\b[^.]*\boptions?\b/i);
    assert.match(
      step,
      /\b(missing|no|without)\b[^.]*\bsource|\bsource\b[^.]*\bmissing\b/i,
    );
    assert.match(step, /Trend source max age/);
    assert.match(step, /default[^.]*\(recommended\)/i);
    assert.match(step, /Should-fix/i);
  });

  const retroTemplate = (heading) =>
    section(readText("docs/retros/_template.md"), heading);
  const previousRetro = /\b(previous|last)\b[^.]*\bretro\b/i;

  it("AC-7: the retro template tables each lesson's measure and this month's value", () => {
    const lessons = flat(retroTemplate("Lessons"));
    assert.match(lessons, /\| Lesson \| Measure \| This month \|/);
    assert.match(lessons, /retro:collect/, "the measure is a collector column");
    assert.match(lessons, /no column measures this/);
  });

  it("AC-7: the retro template's Data compares each measure with the previous retro", () => {
    const data = retroTemplate("Data");
    assert.match(
      flat(data),
      /\| Lesson \| Measure \| Value then \| Value now \|/,
    );
    const prose = data.split("\n").filter((line) => !/^\s*\|/.test(line));
    const found = flat(prose.join("\n"))
      .split(/(?<=\.) /)
      .some(
        (sentence) =>
          /\bcompare/i.test(sentence) &&
          /\bmeasure/i.test(sentence) &&
          previousRetro.test(sentence),
      );
    assert.ok(found, "a Data sentence compares each measure with the last one");
  });

  const retroStep = (wanted) => {
    const skill = readText(".claude/skills/retro/SKILL.md");
    const steps = section(skill, "Steps")
      .split(/^(?=\d+\. )/m)
      .map(flat);
    return steps.some((step) => wanted.every((part) => part.test(step)));
  };

  it("AC-7: a retro step names each lesson's column and its value this month", () => {
    const wanted = [
      /\blesson/i,
      /retro:collect/,
      /\bcolumn\b/i,
      /\bvalue\b/i,
      /\bthis month\b/i,
      /no column measures this/,
    ];
    assert.ok(retroStep(wanted), "one Steps item names the measure");
  });

  it("AC-7: a retro step compares the measures with the previous retro's values", () => {
    const wanted = [/\bcompare/i, previousRetro, /\bmeasure/i, /\bvalue/i];
    assert.ok(retroStep(wanted), "one Steps item compares the measures");
  });
});
