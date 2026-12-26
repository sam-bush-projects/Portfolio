const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText, section } = require("./helpers");

const COMMANDS = [
  `gh api 'repos/{owner}/{repo}/pulls?state=open&base=master&per_page=100' --jq '.[] | select(.head.repo.full_name == .base.repo.full_name) | .number'`,
  "git fetch origin +refs/pull/<n>/head:refs/remotes/origin/pr/<n> ...",
  "node scripts/pr-conflicts.mjs origin/pr/<n> ...",
];

function step(number) {
  const skill = readText(".claude/skills/open-pr/SKILL.md");
  const found = section(skill, "Steps")
    .split(/^(?=\d+\. )/m)
    .find((text) => text.startsWith(`${number}. `));
  assert.ok(found, `open-pr has no step ${number}`);
  return found;
}

describe("cross-pr-conflicts", () => {
  it("AC-3: open-pr step 7 runs the three commands before the push", () => {
    const text = step(7);
    let at = -1;
    for (const command of COMMANDS) {
      const next = text.indexOf(command, at + 1);
      assert.ok(next > at, `step 7 lacks, or misorders: ${command}`);
      at = next;
    }
    const push = text.lastIndexOf("git push -u origin <branch>");
    assert.ok(push > at, "the push must come after pr-conflicts");
  });

  it("AC-3: a conflict goes under Risks and stops nothing, and exit 2 is a skipped check", () => {
    const text = step(7);
    const start = text.indexOf(COMMANDS[0]);
    assert.ok(start >= 0, "step 7 doesn't list the open PRs");
    // From the first command on, so review:verdicts' own exit 2 doesn't count.
    const lines = text.slice(start).split("\n");
    const bullet = (code) =>
      lines.find((line) => new RegExp(`exit ${code}\\b`, "i").test(line)) ?? "";
    assert.match(bullet(1), /push anyway/i);
    assert.match(bullet(1), /Risks/);
    assert.match(bullet(1), /(doesn't|does not) stop `npm run pr:queue`/i);
    assert.match(bullet(2), /skipped check/i);
  });

  it("AC-3: later pushes repeat step 7's checks, and the PR rule names the script", () => {
    for (const number of [11, 13]) {
      assert.match(step(number), /the checks in step 7/, `step ${number}`);
    }
    const rule = readText(".claude/rules/pr.md");
    assert.ok(rule.includes("scripts/pr-conflicts.mjs"));
  });
});
