const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { exists, readText, readYaml, section } = require("./helpers");

const WORKFLOW = ".github/workflows/pr-title.yml";
function workflow() {
  assert.ok(exists(WORKFLOW), `${WORKFLOW} is missing`);
  const doc = readYaml(WORKFLOW);
  const job = doc.jobs["pr-title"];
  assert.ok(job, `${WORKFLOW} has no job pr-title`);
  // Without the file's comments.
  return { doc, job, steps: job.steps, text: JSON.stringify(doc) };
}

// One numbered step of open-pr, with its indented sub-bullets.
const openPrStep = (n) =>
  (section(readText(".claude/skills/open-pr/SKILL.md"), "Steps") ?? "")
    .split(/^(?=\d+\. )/m)
    .find((s) => s.startsWith(`${n}. `)) ?? "";

describe("commit-conventions", () => {
  it("AC-6: pr-title runs on the four pull_request types only", () => {
    const { doc } = workflow();
    assert.deepEqual(Object.keys(doc.on), ["pull_request"]);
    assert.deepEqual(Object.keys(doc.on.pull_request), ["types"]);
    assert.deepEqual(doc.on.pull_request.types.toSorted(), [
      "edited",
      "opened",
      "reopened",
      "synchronize",
    ]);
  });

  it("AC-6: contents: read is the workflow's only permission", () => {
    const { doc, job, text } = workflow();
    assert.deepEqual(doc.permissions, { contents: "read" });
    assert.deepEqual(job.permissions ?? doc.permissions, { contents: "read" });
    assert.doesNotMatch(text, /secrets\b|github\.token/);
  });

  it("AC-6: the one job pr-title has 5 minutes and skips Dependabot", () => {
    const { doc, job } = workflow();
    assert.deepEqual(Object.keys(doc.jobs), ["pr-title"]);
    assert.equal(job["timeout-minutes"], 5);
    // Nothing else is skipped: drafts and forks are checked too.
    assert.equal(
      job.if?.trim(),
      "github.event.pull_request.user.login != 'dependabot[bot]'",
    );
  });

  it("AC-6: the title reaches the script only through env", () => {
    const { steps, text } = workflow();
    for (const { run = "" } of steps) {
      assert.ok(!run.includes("github.event"), run);
      assert.ok(!run.includes("${{"), run);
    }
    const step = steps.find((s) => s.run?.includes("commit-subject.mjs"));
    assert.equal(
      step?.run.trim(),
      'node scripts/commit-subject.mjs --title "$PR_TITLE"',
    );
    assert.equal(step.env?.PR_TITLE, "${{ github.event.pull_request.title }}");
    assert.equal(text.match(/pull_request\.title/g).length, 1);
    // A failing title must fail the job.
    assert.equal(step["continue-on-error"], undefined);
    assert.ok(
      steps.some((s) => s.uses?.startsWith("actions/checkout@")),
      "the script needs a checkout",
    );
  });

  it("AC-6: open-pr step 11 fixes a red pr-title check by editing the title", () => {
    const bullet = openPrStep(11)
      .split(/^(?=\s*- )/m)
      .find((s) => s.includes("pr-title"));
    assert.ok(bullet, "step 11 does not mention the pr-title check");
    assert.match(bullet, /\bred\b/i);
    assert.match(
      bullet,
      /\b(edit|correct|fix|chang|updat)\w*\b[^.]*\btitle\b/i,
    );
    assert.match(bullet, /\b(no|without( a)?) commit\b/i);
  });
});
