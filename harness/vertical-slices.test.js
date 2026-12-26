const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  repoRoot,
  readText,
  exists,
  h2Headings,
  section,
  table,
} = require("./helpers");

const good = () => readText("test-support/fixtures/slices/good.md");
const rowNames = ["Core lines per slice", "Acceptance criteria per slice"];
const limits = `## Limits

| Limit | Value | Where set |
| --- | --- | --- |
| ${rowNames[0]} | 400 | x |
| ${rowNames[1]} | 5 | x |
`;

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

function check(markdown, agentsMd = limits, name = "spec.md") {
  const { checkSpecSlices } = require("./spec-slices");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slices-"));
  temps.push(dir);
  fs.writeFileSync(path.join(dir, name), markdown);
  return checkSpecSlices(dir, agentsMd);
}

function edit(text, from, to) {
  const copy = text.replace(from, to);
  assert.notEqual(copy, text, `the edit ${from} changed nothing`);
  return copy;
}

function assertOne(messages, ...patterns) {
  assert.equal(messages.length, 1, JSON.stringify(messages));
  for (const pattern of patterns) assert.match(messages[0], pattern);
}

const noTable = () => edit(good(), /## Slices[\s\S]*$/, "");
const acs = (to) => edit(good(), "AC-6, AC-7", to);
const est = (to) => edit(good(), "400", to);
const six = () => edit(acs("AC-7"), "AC-4, AC-5", "AC-4, AC-5, AC-6");
const bare = () => edit(good(), "Walking skeleton: ", "");
// [problem, spec with only that problem, what its one message says]
const badCases = [
  ["no Slices table", noTable, /no Slices table/],
  ["an unsliced AC", () => acs("AC-6"), /AC-7.*in no slice/],
  ["a repeated AC", () => acs("AC-5, AC-6, AC-7"), /AC-5.*more than one/],
  ["an unknown AC", () => acs("AC-6, AC-7, AC-9"), /slice 2.*unknown.*AC-9/],
  ["6 criteria", six, /slice 1.*6 criteria \(limit 5\)/],
  ["401 lines", () => est("401"), /slice 2.*401.*core lines \(limit 400\)/],
  ["a wordy estimate", () => est("many"), /slice 2.*many.*core lines/],
  ["400ish lines", () => est("400ish"), /slice 2.*400ish.*core lines/],
  ["no skeleton", bare, /slice 1.*Walking skeleton:/],
];

// Markdown wraps lines, so match against one line per step or bullet.
const flat = (text) => (text ?? "").replace(/\s+/g, " ");
const numbered = (markdown) =>
  (section(markdown, "Steps") ?? "")
    .split(/\n(?=\d+\. )/)
    .filter((s) => /^\d+\. /.test(s))
    .map(flat);
const bullets = (markdown, heading) =>
  (section(markdown, heading) ?? "").split(/^- /m).slice(1).map(flat);
const agent = (name) => readText(`.claude/agents/${name}.md`);

describe("vertical-slices", () => {
  it("AC-1: the template has a Slices table and the README has Slice rules", () => {
    const template = readText("docs/specs/_template.md");
    const h2 = h2Headings(template);
    assert.equal(h2[h2.indexOf("Acceptance criteria") + 1], "Slices");
    const [row] = table(section(template, "Slices"));
    const columns = ["#", "ACs", "What ships", "Est. core lines"];
    assert.deepEqual(Object.keys(row ?? {}), columns);
    const rules = section(readText("docs/specs/README.md"), "Slice rules");
    assert.ok(rules, "docs/specs/README.md has no ## Slice rules");
    assert.match(rules, /walking skeleton/i);
    assert.match(rules, /Core lines per slice(?!, hard cap)/);
    assert.match(rules, /Core lines per slice, hard cap/);
    assert.match(rules, /Acceptance criteria per slice/);
  });

  for (const [problem, markdown, pattern] of badCases) {
    it(`AC-2: ${problem} gives exactly one message`, () => {
      assertOne(check(markdown()), /spec\.md/, pattern);
    });
  }

  it("AC-2: a good spec and an exempt spec give no messages", () => {
    assert.deepEqual(check(good()), []);
    assert.deepEqual(check(noTable(), limits, "hooks.md"), []);
  });

  it("AC-3: the repo's specs pass and vertical-slices is not exempt", () => {
    const { checkSpecSlices, LEGACY_UNSLICED } = require("./spec-slices");
    assert.ok(!LEGACY_UNSLICED.includes("vertical-slices"));
    for (const slug of LEGACY_UNSLICED.filter((s) => s !== "public-cutover"))
      assert.ok(
        exists(`docs/specs/${slug}.md`),
        `exempt spec ${slug} does not exist`,
      );
    const specs = path.join(repoRoot, "docs/specs");
    assert.deepEqual(checkSpecSlices(specs, readText("AGENTS.md")), []);
  });

  it("AC-4: AGENTS.md holds the limits and the checker reads them", () => {
    const agents = readText("AGENTS.md");
    const rows = table(section(agents, "Limits"));
    const value = (name) => rows.find((r) => r.Limit === name)?.Value;
    assert.deepEqual(rowNames.map(value), ["400", "5"]);
    assert.match(section(agents, "Conventions"), /One slice per PR/);

    const target = /(\|\s*Core lines per slice\s*\|\s*)400\b/;
    const messages = check(
      good(),
      edit(agents, target, (_, cell) => `${cell}100`),
    );
    assert.ok(messages.length > 0, "the good spec passes a target of 100");
    for (const message of messages)
      assert.match(message, /spec\.md.*core lines/);

    for (const name of rowNames) {
      const row = new RegExp(`^\\|\\s*${name}\\s*\\|.*\\n`, "m");
      const without = check(good(), edit(agents, row, ""));
      assertOne(without, /AGENTS\.md/, new RegExp(`"${name}" row`));
    }
  });

  it("AC-5: write-spec slices the criteria, shows the table and stops", () => {
    const skill = readText(".claude/skills/write-spec/SKILL.md");
    const steps = section(skill, "Steps").split(/\n(?=\d+\. )/);
    const slicing = steps.find(
      (s) => /^\d+\. /.test(s) && /walking skeleton/i.test(s),
    );
    assert.ok(slicing, "no numbered step names the walking skeleton");
    for (const part of [/criteri/i, /\bslices\b/i, /slice 1/i])
      assert.match(slicing, part);
    const approval = steps.find((s) => s.includes("Ask the human to approve"));
    assert.match(approval ?? "", /Slices table/);
    const stops = section(skill, "Stop and report if").split(/\n(?=- )/);
    const oversize = (b) =>
      /\bslice\b/i.test(b) && /limit/i.test(b) && /split/i.test(b);
    assert.ok(
      stops.some(oversize),
      "no stop for a slice over a limit that can't be split",
    );
  });

  it("AC-9: the README lists the size signs and write-spec checks them", () => {
    const rules = section(readText("docs/specs/README.md"), "Slice rules");
    const signs = (rules ?? "")
      .split(/^(?=### )/m)
      .find((part) => part.startsWith("### Size signs"));
    assert.ok(signs, "Slice rules has no ### Size signs section");
    for (const name of [
      "Two intents",
      "Wide context",
      "Generic helper inside the slice",
      "Heavy test setup",
      "Pass-through",
      "Copied boilerplate",
    ])
      assert.ok(flat(signs).includes(name), `Size signs lacks ${name}`);
    const slicing = numbered(readText(".claude/skills/write-spec/SKILL.md"));
    const step = slicing.find((s) => /walking skeleton/i.test(s));
    assert.match(step ?? "", /size signs?/i);
  });

  it("AC-10: the planner, test-writer and implementer work on one slice", () => {
    for (const name of ["planner", "test-writer", "implementer"]) {
      const inputs = flat(section(agent(name), "Inputs"));
      assert.match(inputs, /\bslice\b/i, `${name} Inputs names no slice`);
    }

    const planner = agent("planner");
    assert.ok(
      numbered(planner).some(
        (s) =>
          /\border/i.test(s) && /\btests?\b.*\bsource\b.*\bdocs?\b/i.test(s),
      ),
      "no planner step orders files as tests, source, docs",
    );
    const report = section(planner, "Report") ?? "";
    assert.match(report, /^\s*Slice\b/im, "planner Report has no Slice line");
    assert.match(flat(report), /\best(\.|imate)/i);
    assert.match(flat(report), /size signs?/i);

    const writer = agent("test-writer");
    const limitsToSlice = (item) =>
      /\bslice\b/i.test(item) &&
      /test|criteri|AC-/i.test(item) &&
      /\bonly\b|outside|another|other slice/i.test(item);
    assert.ok(
      [...numbered(writer), ...bullets(writer, "Never")].some(limitsToSlice),
      "test-writer is not limited to the slice's criteria",
    );
  });

  it("AC-11: the reviewer finds and measures the slice by itself", () => {
    const reviewer = agent("reviewer");
    const inputs = bullets(reviewer, "Inputs");
    assert.equal(inputs.length, 3, JSON.stringify(inputs));
    assert.match(inputs[0], /spec path/i);
    assert.match(inputs[1], /base ref/i);
    assert.match(inputs[2], /^Nothing else/);

    const steps = numbered(reviewer);
    assert.ok(
      steps.some((s) => /\bslice\b/i.test(s) && /Slices`? table/.test(s)),
      "no step finds the slice from the Slices table",
    );
    assert.ok(
      steps.some((s) => s.includes("git diff -w --numstat <base>...HEAD")),
      "no step measures with git diff -w --numstat",
    );
    const findings = steps.find(
      (s) => /Should-fix/i.test(s) && /\bslice\b/i.test(s),
    );
    assert.ok(findings, "no step reports slice problems under Should-fix");
    for (const problem of [
      /outside (the |that |its )?slice/i,
      /second concern/i,
      /size signs?/i,
      /(over|above|exceed\w*|more than) (the )?(hard )?cap/i,
    ])
      assert.match(findings, problem);
  });

  it("AC-12: implement-spec builds one approved slice and stops", () => {
    const file = ".claude/skills/implement-spec/SKILL.md";
    assert.ok(exists(file), `${file} is missing`);
    const skill = readText(file);
    const steps = numbered(skill);
    const all = steps.join(" ");

    assert.ok(
      [...bullets(skill, "Stop and report if"), ...steps].some((s) =>
        /(\bnot\b|isn't|unless).{0,40}\bapproved\b/i.test(s),
      ),
      "no stop on a spec that isn't approved",
    );

    const agents = ["planner", "test-writer", "implementer", "reviewer"];
    const at = agents.map((name) => all.search(new RegExp(`\\b${name}\\b`)));
    assert.ok(!at.includes(-1), `Steps must run ${agents.join(", ")}`);
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
      "agents out of order",
    );
    assert.match(all, /\b(one|first|single)\b.{0,60}\bslice\b/i);

    const stepOf = (pattern) => steps.findIndex((s) => pattern.test(s));
    const planReview = stepOf(
      /review the plan yourself|main session reviews\b.{0,40}\bplan\b/i,
    );
    assert.notEqual(planReview, -1, "no step has the main session review it");
    assert.ok(planReview >= stepOf(/\bplanner\b/), "review precedes planner");
    assert.ok(
      planReview <= stepOf(/\btest-writer\b/),
      "test-writer runs before the plan is reviewed",
    );

    const review = steps[stepOf(/\breviewer\b/)];
    for (const part of [/\bonly\b/i, /spec path/i, /base ref|origin\/master/i])
      assert.match(review, part);

    assert.ok(
      steps.some(
        (s) =>
          /without asking/i.test(s) && /commit/i.test(s) && /`open-pr`/.test(s),
      ),
      "no step commits through open-pr without asking",
    );
    assert.ok(
      bullets(skill, "Never").some((b) =>
        /(second|another|next|more than one).{0,20}\bslice\b/i.test(b),
      ),
      "Never does not forbid a second slice",
    );
    const listed = section(readText("AGENTS.md"), "Skills");
    assert.match(listed ?? "", /`implement-spec`/);
  });
});
