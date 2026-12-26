const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText, readJson, section } = require("./helpers");

// Markdown wraps and quotes freely: match on one line, with plain apostrophes.
const flat = (text) => (text ?? "").replace(/\s+/g, " ").replace(/’/g, "'");
const must = (text, where, ...rules) => {
  for (const rule of rules)
    assert.match(flat(text), rule, `${where} lacks ${rule}`);
};

const skill = () => readText(".claude/skills/open-pr/SKILL.md");
const steps = () => section(skill(), "Steps").split(/^(?=\d+\. )/m);
const queueStep = () => {
  const step = steps().find((s) => s.includes("npm run pr:queue -- "));
  assert.ok(step, "open-pr has no step that runs npm run pr:queue");
  return step;
};
const ONLY_ASKED = /only (if|when) the human asked/i;

describe("agent-queue", () => {
  it("AC-7: AGENTS.md allows queueing only by the command", () => {
    const agents = readText("AGENTS.md");
    must(
      section(agents, "Boundaries"),
      "Boundaries",
      /never merge, approve PRs?,? or push to `master`/i,
      /never enable auto-merge or queue a PR, except with `npm run pr:queue`/i,
      /when the human asked for that PR/i,
    );
    const prs = section(agents, "Pull requests");
    must(prs, "Pull requests", /`npm run pr:queue`/, ONLY_ASKED, /deploys/i);
    const guard = section(agents, "Guardrails");
    must(guard, "Guardrails", /pr:queue/);
    // The rollback gap moved to the rule file (context-budget slice 2).
    const rules = readText(".claude/rules/guardrails.md");
    must(rules, "rules/guardrails.md", /roll(ed)?[ -]?back/i);
  });

  it("AC-7: open-pr says what counts as asking", () => {
    must(
      queueStep(),
      "queue step",
      ONLY_ASKED,
      /queue it when it's green/i,
      /project chat/i,
      /word for word/i,
      /never counts?.*another agent.*comment.*review.*file.*general wish/i,
      /"?wait"? cancels/i,
    );
  });

  it("AC-7: open-pr says when --live is allowed and what stops an agent", () => {
    must(
      queueStep(),
      "queue step",
      /`--live`.{0,60}\bagreed after you told them in this thread\b[^.]*\bchanges the live site\b[^.]*\bwhat changes\b/i,
      /what changes/i,
      /ask once more/i,
      /never add it on your own/i,
      /human step.*Risks.*before the merge/i,
      /blocking review finding.*unanswered/i,
    );
  });

  it("AC-7: open-pr tells the human at hand-over what merging does", () => {
    const handOver = steps().find(
      (s) => !s.includes("npm run pr:queue -- ") && /is ready/i.test(flat(s)),
    );
    must(handOver, "hand-over step", /merging deploys/i, /what goes live/i);
  });

  it("AC-7: open-pr Never and the PR template keep the limits", () => {
    must(
      section(skill(), "Never"),
      "open-pr Never",
      /merge, approve.*queue a PR, except with `npm run pr:queue`.*\bown\b.*every check.*green.*any other only when the human asked/i,
      /push to `master`/i,
    );
    const template = readText(".github/pull_request_template.md");
    must(
      template.slice(template.indexOf("## Reviewer checklist")),
      "PR template",
      /never merge, approve.*push to `master`/i,
      /only with `npm run pr:queue`/i,
      /only when the human asked/i,
      /merging deploys/i,
    );
  });

  it("AC-7: the command runs outside the sandbox and asks first", () => {
    const { sandbox, permissions } = readJson(".claude/settings.json");
    const command = "npm run pr:queue *";
    assert.ok(sandbox.excludedCommands.includes(command), "not excluded");
    assert.ok(permissions.ask.includes(`Bash(${command})`), "not in ask");
    assert.ok(!permissions.allow.some((r) => r.includes("pr:queue")));
  });
});
