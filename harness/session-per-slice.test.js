const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  exists,
  frontmatter,
  readText,
  readLimit,
  section,
  repoRoot,
} = require("./helpers");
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

function handoff(front = FRONT, omit, slices = SECTIONS.Slices) {
  const body = Object.entries({ ...SECTIONS, Slices: slices })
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

const project = (text, spec = SPEC) =>
  check({ "docs/specs/demo.md": spec, "docs/handoffs/demo.md": text });

/** A spec whose Slices table has the slices 1 to `count`. */
function slicedSpec(count) {
  const rows = Array.from(
    { length: count },
    (_, i) => `| ${i + 1} | AC-${i + 1} |\n`,
  );
  return `---\nstatus: approved\n---\n\n## Slices\n\n| # | ACs |\n| - | - |\n${rows.join("")}`;
}

/** A handoff with one Slices row per `[number, state, branch]`. */
function withRows(...rows) {
  const body = rows.map(
    ([number, state, branch = ""]) => `| ${number} | ${state} | ${branch} | |`,
  );
  const slices = ["| # | State | Branch | PR |", "| - | - | - | - |", ...body];
  return handoff(FRONT, undefined, slices.join("\n"));
}

const OPEN_PR = ".claude/skills/open-pr/SKILL.md";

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

  it("AC-4: a Slices table that disagrees with the spec, or has a bad state or branch, gives one message", () => {
    const three = slicedSpec(3);
    const notStarted = (number) => [number, "not started"];
    const broken = {
      "a slice is missing": [
        withRows(notStarted(1), notStarted(2)),
        /slice|number/i,
      ],
      "an extra slice": [
        withRows(...[1, 2, 3, 4].map(notStarted)),
        /slice|number/i,
      ],
      "an unknown state": [
        withRows([1, "done", "feat/a"], notStarted(2), notStarted(3)),
        /state/i,
      ],
      "two rows in progress": [
        withRows(
          [1, "in progress", "feat/a"],
          [2, "in progress", "feat/b"],
          notStarted(3),
        ),
        /in progress/i,
      ],
      "in review with no branch": [
        withRows([1, "in review"], notStarted(2), notStarted(3)),
        /branch/i,
      ],
      "merged with no branch": [
        withRows([1, "merged"], notStarted(2), notStarted(3)),
        /branch/i,
      ],
    };
    const prefix = "handoffs: docs/handoffs/demo.md: ";
    for (const [name, [text, problem]] of Object.entries(broken)) {
      const errors = project(text, three);
      assert.equal(errors.length, 1, `${name}: ${JSON.stringify(errors)}`);
      assert.ok(errors[0].startsWith(prefix), `${name}: ${errors[0]}`);
      assert.match(errors[0].slice(prefix.length), problem, name);
    }

    const valid = withRows(
      [1, "merged", "feat/a"],
      [2, "in review", "feat/b"],
      [3, "in progress", "feat/c"],
      notStarted(4),
    );
    assert.deepEqual(project(valid, slicedSpec(4)), []);

    const unsliced = "---\nstatus: approved\n---\n\n# demo\n";
    assert.deepEqual(
      project(withRows(notStarted(1), notStarted(2)), unsliced),
      [],
    );
  });

  it("AC-5: open-pr updates the handoff, reports CI once and stops; it and AGENTS.md say who goes on", () => {
    const skill = readText(OPEN_PR);
    const stepsText = section(skill, "Steps");
    const steps = stepsText.split(/^(?=\d+\. )/m);
    const step = (n) => steps.find((s) => s.startsWith(`${n}. `)) ?? "";

    // Step 4 commits, so step 3 is before the commit.
    assert.match(step(4), /git commit/);
    for (const fact of [
      /handoff/i,
      /\bNext session\b/,
      /\brow\b[^.]*`in review`[^.]*\bbranch\b/i,
    ]) {
      assert.match(step(3), fact, "step 3 updates the handoff");
    }

    for (const fact of [
      /\bCI state\b/i,
      /\bonce\b/i,
      /\breport/i,
      /\bPR (link|URL)\b/i,
      /\b(then|and)\s+(stop|end)s?\b(?!\s+and\s+ask)/i,
    ]) {
      assert.match(step(11), fact, "step 11 reports once and stops");
    }

    // A sentence that forbids waiting is fine; one that asks for it is not.
    const asked = [frontmatter(skill).description, stepsText]
      .join("\n")
      .split(/(?<=[.;:])\s+|\n/)
      .filter((s) => !/\b(never|not|no|don't|without)\b/i.test(s));
    for (const waiting of [
      /\b(watch|wait|poll|sleep)\w*\b[^.]{0,60}\b(CI|checks?)\b/i,
      /\bCI\b[^.]{0,40}\b(watch|wait|poll|sleep)\w*/i,
      /\buntil\s+(every|all)\s+(the\s+)?checks?\b/i,
    ]) {
      assert.deepEqual(
        asked.filter((s) => waiting.test(s)),
        [],
        "open-pr tells the agent to wait for CI",
      );
    }

    const never = section(skill, "Never").split(/^(?=- )/m);
    assert.ok(
      never.some((bullet) =>
        [/\bpoll/i, /\bwatch/i, /\bsleep/i, /\bCI\b/].every((f) =>
          f.test(bullet),
        ),
      ),
      "open-pr Never forbids polling, watching and sleeping on CI",
    );

    const places = {
      "open-pr step 11": step(11),
      "AGENTS.md Sessions": section(readText("AGENTS.md"), "Sessions"),
    };
    for (const [where, text] of Object.entries(places)) {
      for (const fact of [
        /\bcloud (thread|session)\b[^\n]*\bfix/i,
        /\bcloud (thread|session)\b[^\n]*\bqueue/i,
        /\b(its own|that) PR\b/i,
        /\blocal session\b[^\n]*(red check\b[^\n]*\bnew session|new session\b[^\n]*\bred check)/i,
      ]) {
        assert.match(text, fact, where);
      }
    }
  });
});
