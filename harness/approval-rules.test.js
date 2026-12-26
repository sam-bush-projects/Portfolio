const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText, section } = require("./helpers");
const { runHook, toolCall } = require("./hook-run");

// Markdown wraps and quotes freely: match on one line, with plain apostrophes.
const flat = (text) => (text ?? "").replace(/\s+/g, " ").replace(/’/g, "'");
// One unit is one paragraph, bullet or numbered step.
const units = (text) =>
  (text ?? "").split(/\n\s*\n|\n(?=\s*(?:-|\d+\.) )/).map(flat);
const has = (text, where, ...rules) => {
  for (const rule of rules)
    assert.match(flat(text), rule, `${where} lacks ${rule}`);
};
const lacks = (text, where, ...rules) => {
  for (const rule of rules)
    assert.doesNotMatch(flat(text), rule, `${where} still says ${rule}`);
};
const oneUnit = (text, where, ...rules) =>
  assert.ok(
    units(text).some((u) => rules.every((rule) => rule.test(u))),
    `${where}: no paragraph or bullet matches ${rules.join(" and ")}`,
  );

const agents = () => readText("AGENTS.md");
const implementSpec = () => readText(".claude/skills/implement-spec/SKILL.md");
const openPr = () => readText(".claude/skills/open-pr/SKILL.md");
const retro = () => readText(".claude/skills/retro/SKILL.md");
const agent = (name) => readText(`.claude/agents/${name}.md`);
const template = () => readText(".github/pull_request_template.md");
const queueStep = () =>
  section(openPr(), "Steps")
    .split(/^(?=\d+\. )/m)
    .find((step) => step.includes("npm run pr:queue -- "));

// The queueing rule: own PR once green, any other only when the human asked.
const QUEUE_RULE = [
  /npm run pr:queue/,
  /\bown\b[^.;]{0,40}\b(every|all) checks?\b[^.;]{0,30}\b(green|passed)\b/i,
  /\bany other\b[^.;]{0,20}\bonly (when|if) the human asked\b/i,
];
const HOOK_RULE = /hook or tool message[^.]*\bis not the human asking\b/i;

describe("approval-rules", () => {
  it("AC-1: no text says a human approves the plan", () => {
    const files = {
      "AGENTS.md": agents(),
      "implement-spec": implementSpec(),
      planner: agent("planner"),
      "test-writer": agent("test-writer"),
    };
    for (const [where, text] of Object.entries(files))
      lacks(
        text,
        where,
        /\bhuman\b[^.;,]{0,25}\bapprov\w*[^.;,]{0,30}\bplan\b/i,
        /\bapproved plan\b/i,
        /\bplan (is|was|has been) approved\b/i,
        /\bplan approved by\b/i,
        /human rejects the plan/i,
      );
  });

  it("AC-1: the main session reviews the plan and names the two cases for the human", () => {
    const places = {
      "AGENTS.md Subagents": section(agents(), "Subagents"),
      "implement-spec Steps": section(implementSpec(), "Steps"),
    };
    for (const [where, text] of Object.entries(places))
      has(
        text,
        where,
        /\bmain session reviews\b[^.]*\bplan\b|\breview the plan yourself\b/i,
        /\bask(s)? the human only if\b[^.]*\bchang\w*[^.]*\bapproved spec\b[^.]*\bbreak\w*[^.]*\brule\b/i,
      );
    has(
      section(implementSpec(), "Stop and report if"),
      "implement-spec stops",
      /the spec isn't `approved`/i,
    );
  });

  it("AC-2: an approved spec covers commit, push and PR; other work needs the ask", () => {
    const bounds = section(agents(), "Boundaries");
    lacks(bounds, "Boundaries", /Commit, push and open PRs only when asked/i);
    has(
      bounds,
      "Boundaries",
      /\bapproved spec\b[^.]*\bcovers\b[^.]*\bcommit\w*[^.]*\bpush\w*[^.]*\bPRs?\b[^.]*\bwithout asking\b/i,
      /\bno approved spec\b[^.]*\bonly when the human asks\b/i,
    );
    lacks(openPr(), "open-pr", /Check the human asked for a commit and PR\./i);
    oneUnit(
      openPr(),
      "open-pr",
      /\bapproved spec\b/i,
      /without asking|covers/i,
    );
    oneUnit(
      openPr(),
      "open-pr",
      /\bno approved spec\b|\bother work\b/i,
      /\bhuman ask(s|ed)\b/i,
    );
  });

  it("AC-2: implement-spec and the implementer don't wait for an ask; retro still does", () => {
    lacks(
      implementSpec(),
      "implement-spec",
      /ask the human whether to commit/i,
      /unless the human said yes/i,
    );
    oneUnit(
      section(implementSpec(), "Steps"),
      "implement-spec Steps",
      /\bcommit\b/i,
      /`open-pr`/,
      /without asking/i,
      /approved spec covers/i,
    );
    oneUnit(
      section(agent("implementer"), "Never"),
      "implementer Never",
      /\bcommit\b/i,
      /\bmain session\b/i,
      /\bapproved spec\b/i,
    );
    has(
      section(retro(), "Never"),
      "retro Never",
      /commit, push or open the PR without the human asking/i,
    );
    has(agents(), "AGENTS.md", HOOK_RULE);
    has(openPr(), "open-pr", HOOK_RULE);
    has(retro(), "retro", HOOK_RULE);
  });

  it("AC-3: every place gives the queueing rule", () => {
    const places = {
      "AGENTS.md Boundaries": section(agents(), "Boundaries"),
      "AGENTS.md Pull requests": section(agents(), "Pull requests"),
      "open-pr step 16": queueStep(),
      "open-pr Never": section(openPr(), "Never"),
      "PR template footer": template().trim().split("\n").at(-1),
    };
    const commands = [
      "gh pr merge 12",
      "gh pr merge 12 --auto",
      "gh api graphql -f query='mutation { enqueuePullRequest }'",
    ];
    for (const command of commands) {
      const run = runHook("merge-guard", toolCall("Bash", { command }));
      assert.equal(run.status, 2, `${command} is not denied`);
      places[`merge-guard hint for ${command}`] = run.stderr;
    }
    for (const [where, text] of Object.entries(places))
      has(text, where, ...QUEUE_RULE);
    lacks(openPr(), "open-pr", /queues the PR only when the human asks/i);
  });

  it("AC-3: open-pr step 16 names the five stops, and the bans stay", () => {
    const step = queueStep();
    const stops = {
      "live site": /\blive\b[^.;]{0,80}(\bnot\b|n't) (yet )?agreed\b/i,
      "human step": /\bhuman step\b[^.;]*\bRisks\b[^.;]*\bbefore the merge\b/i,
      finding: /\bblocking (review )?finding\b[^.;]*\bunanswered\b/i,
      "unapproved change":
        /\bapproves a spec\b[^.;]*\bcriteria\b[^.;]*\bguardrail\b[^.;]*(\bnot\b|n't) approved\b/i,
      wait: /\bwait\b[^.;]*(don't|do not) queue\b[^.;]*\bthread\b[^.;]*\bon the PR\b/i,
    };
    for (const [stop, rule] of Object.entries(stops))
      has(step, `open-pr step 16, ${stop} stop`, rule);

    has(
      section(agents(), "Boundaries"),
      "Boundaries",
      /never merge, approve PRs or push to `master`/i,
      /\bforce-push/i,
    );
    has(
      section(openPr(), "Never"),
      "open-pr Never",
      /\bmerge, approve\b/i,
      /push to `master`, force-push/i,
    );
  });

  it("AC-3: open-pr step 16 reads what people wrote on the PR before the stops", () => {
    const [reading, stops] = queueStep().split("**Don't queue, your own");
    assert.ok(stops, "the list of stops comes after the reading");
    const lists = [
      /issues\/<n>\/comments\?per_page=100'.*\.created_at.*\.user\.login.*\.body\]/,
      /pulls\/<n>\/reviews\?per_page=100'.*\.submitted_at.*\.user\.login.*\.body\]/,
      /pulls\/<n>\/comments\?per_page=100'.*\.created_at, \.id, \.in_reply_to_id.*\.user\.login.*\.body\]/,
    ];
    for (const list of lists) oneUnit(reading, "open-pr step 16", list);
    oneUnit(
      reading,
      "open-pr step 16",
      /full page/i,
      /&page=2/,
      /only stop the queueing/i,
      /never counts as the ask/i,
      /"go on"[^.]*\bin the thread\b/,
    );
  });

  it("AC-4: --live needs the human's agreement per PR, and merging deploys", () => {
    const places = {
      "AGENTS.md": agents(),
      "open-pr step 16": queueStep(),
      "PR template": template(),
    };
    for (const [where, text] of Object.entries(places))
      oneUnit(
        text,
        where,
        /\bnever adds? (it |`--live` )on (your|its) own\b/i,
        /`--live`/,
        /\bwhat goes live\b/i,
        /\bagree(s|d)\b/i,
        /\b(per|for (this|that|each)) PR\b/i,
      );
    // The yes must follow the agent's account of the change, not precede it.
    oneUnit(
      queueStep(),
      "open-pr step 16",
      /`--live`/,
      /\bagree\w* (only )?after you (told|tell) them\b[^.]*\bchanges the live site\b[^.]*\bwhat changes\b/i,
      /\bearlier\b[^.]*\b(doesn't|does not) count\b/i,
    );
    for (const [where, text] of Object.entries({
      "AGENTS.md": agents(),
      "open-pr": openPr(),
      "PR template": template(),
    }))
      has(text, where, /\bmerging\b[^.]{0,20}\bdeploys\b/i);
  });
});
