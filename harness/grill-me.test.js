// The grill-me skill, its brief template and how write-spec uses a brief.
// Spec: docs/specs/grill-me.md.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  readText,
  exists,
  frontmatter,
  h2Headings,
  section,
} = require("./helpers");

const GRILL_ME = ".claude/skills/grill-me/SKILL.md";
const WRITE_SPEC = ".claude/skills/write-spec/SKILL.md";
const TEMPLATE = "docs/briefs/_template.md";
const BRIEF_SECTIONS = [
  "Goal",
  "Who it is for",
  "Success looks like",
  "In",
  "Out",
  "How it works",
  "Decisions",
  "Assumptions",
  "Specs to write",
];

function read(file) {
  assert.ok(exists(file), `${file} is missing`);
  return readText(file);
}

/** True when one sentence (or line) of `text` matches every pattern. */
function sentenceWith(text, ...patterns) {
  return text
    .split(/(?<=[.!?;])\s+|\n/)
    .some((s) => patterns.every((p) => p.test(s)));
}

describe("grill-me", () => {
  it("AC-2: Steps look up facts and ask for decisions in numbered rounds with recommended answers", () => {
    const steps = section(read(GRILL_ME), "Steps") ?? "";
    const rules = {
      "look up facts": [/\blooks?\b.*\bup\b/i, /\bfacts?\b/i],
      "ask only for decisions": [/\bask/i, /\bonly\b/i, /\bdecisions?\b/i],
      "ask in rounds": [/\bask/i, /\brounds\b/i],
      "number the questions": [/\bnumber(s|ed)?\b/i, /\bquestions?\b/i],
      "a recommended answer and its reason with each": [
        /\b(each|every)\b/i,
        /\brecommended answer\b/i,
        /\breason\b/i,
      ],
      "hold back a question that depends on an open one": [
        /\bdepends?\b/i,
        /\b(open|unanswered)\b/i,
        /\b(waits?|later|hold|held)\b/i,
      ],
      "unanswered questions become assumptions": [
        /\b(open|unanswered)\b/i,
        /\bassumptions?\b/i,
        /\b(becomes?|turns?|record|write)/i,
      ],
    };
    for (const [rule, patterns] of Object.entries(rules)) {
      assert.ok(sentenceWith(steps, ...patterns), `Steps must say: ${rule}`);
    }
  });

  it("AC-2: Never forbids code, tests or a spec during the interview, and agreed without a yes; no plugin", () => {
    const text = read(GRILL_ME);
    const never = section(text, "Never") ?? "";
    assert.ok(
      sentenceWith(
        never,
        /\bwrit/i,
        /\bcode\b/i,
        /\btests?\b/i,
        /\bspec\b/i,
        /\binterview\b/i,
      ),
      "Never must forbid writing code, tests or a spec during the interview",
    );
    assert.ok(
      sentenceWith(
        never,
        /status: agreed/,
        /\b(without|before|until)\b/i,
        /\byes\b/i,
      ),
      "Never must forbid status: agreed without the person's yes",
    );
    assert.doesNotMatch(text, /mattpocock-skills/i);
  });

  it("AC-3: the brief template is a draft with nine sections; Steps and Report say the brief is uncommitted", () => {
    const template = read(TEMPLATE);
    const meta = frontmatter(template);
    assert.equal(meta.status, "draft");
    assert.ok("agreed-date" in meta, "the template needs an agreed-date key");
    assert.deepEqual(h2Headings(template), BRIEF_SECTIONS);

    const skill = read(GRILL_ME);
    const steps = section(skill, "Steps") ?? "";
    for (const file of [TEMPLATE, "docs/briefs/<slug>.md"]) {
      assert.ok(steps.includes(file), `Steps must name ${file}`);
    }
    for (const heading of ["Steps", "Report"]) {
      assert.match(
        section(skill, heading) ?? "",
        /\buncommitted\b/i,
        `${heading} must say the brief is uncommitted`,
      );
    }
  });

  it("AC-4: write-spec uses only an agreed brief, works without one and suggests grill-me when vague", () => {
    const text = read(WRITE_SPEC);
    const steps = section(text, "Steps") ?? "";
    assert.ok(
      sentenceWith(steps, /\bbrief\b/i, /status: agreed/, /\bonly\b/i),
      "Steps must use a brief only when it says status: agreed",
    );
    assert.ok(
      sentenceWith(steps, /\bassumptions?\b/i, /\bopen questions?\b/i),
      "Steps must turn the brief's assumptions into open questions",
    );
    assert.ok(
      sentenceWith(
        steps,
        /\b(no|without)( an?| such)?( agreed)? brief\b/i,
        /\bwork from the request\b/i,
      ),
      "Steps must say to work from the request with no agreed brief",
    );
    assert.ok(
      sentenceWith(text, /\bvague\b/i, /\bsuggest/i, /\bgrill-me\b/),
      "write-spec must suggest grill-me for a vague request",
    );
  });
});
