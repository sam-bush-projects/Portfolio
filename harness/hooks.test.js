const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  repoRoot,
  readText,
  readJson,
  exists,
  frontmatter,
  section,
  table,
} = require("./helpers");
const { HOOKS_DIR, toolCall } = require("./hook-run");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SETTINGS = ".claude/settings.json";
const UNLOCK = "mv .claude/settings.json .claude/settings.json.off";

// The Wiring table in docs/specs/hooks.md, plus agent-scope from
// docs/specs/guardrails.md, plus review-record and review-gate from
// docs/specs/pre-push-review.md (hooks AC-1 amended to seven hooks), plus usage-watch from
// docs/specs/usage-handoff.md (hooks AC-1 amended to eight hooks).
const WIRING = [
  {
    event: "PreToolUse",
    matcher: [
      "Read",
      "Edit",
      "MultiEdit",
      "Write",
      "NotebookEdit",
      "Grep",
      "Bash",
    ],
    hook: "secrets-guard",
    timeout: 10,
  },
  { event: "PreToolUse", matcher: ["Bash"], hook: "merge-guard", timeout: 10 },
  {
    event: "PreToolUse",
    matcher: ["Edit", "MultiEdit", "Write", "NotebookEdit"],
    hook: "agent-scope",
    timeout: 10,
  },
  {
    event: "PostToolUse",
    matcher: ["Edit", "MultiEdit", "Write"],
    hook: "after-edit",
    timeout: 120,
  },
  { event: "Stop", matcher: null, hook: "stop-check", timeout: 300 },
  {
    event: "SubagentStop",
    matcher: ["reviewer"],
    hook: "review-record",
    timeout: 30,
  },
  { event: "PreToolUse", matcher: ["Bash"], hook: "review-gate", timeout: 10 },
  {
    event: "UserPromptSubmit",
    matcher: null,
    hook: "usage-watch",
    timeout: 10,
  },
  { event: "PostToolUse", matcher: null, hook: "usage-watch", timeout: 10 },
];

/** Every registered command hook as {event, matcher[], command, timeout}. */
function registered() {
  const hooks = readJson(SETTINGS).hooks ?? {};
  return Object.entries(hooks).flatMap(([event, groups]) =>
    groups.flatMap((group) =>
      (group.hooks ?? []).map((h) => ({
        event,
        matcher: group.matcher ? group.matcher.split("|").sort() : null,
        command: h.command,
        type: h.type,
        timeout: h.timeout,
      })),
    ),
  );
}

function launch(hook, input, env) {
  return spawnSync("/bin/sh", [path.join(HOOKS_DIR, "run.sh"), hook], {
    cwd: repoRoot,
    input: JSON.stringify(input),
    encoding: "utf8",
    env,
    timeout: 60_000,
  });
}

describe("hooks", () => {
  it("AC-1: settings.json registers exactly the eight hooks through the launcher", () => {
    assert.ok(exists(SETTINGS), `${SETTINGS} is missing`);
    const actual = registered();
    assert.equal(actual.length, WIRING.length, "number of registered hooks");
    const names = new Set(actual.map((h) => h.command?.split("run.sh ")[1]));
    assert.equal(names.size, 8, "number of distinct hooks");
    for (const want of WIRING) {
      const got = actual.find(
        (h) =>
          h.event === want.event && h.command?.includes(`run.sh ${want.hook}`),
      );
      assert.ok(got, `${want.hook} is not registered`);
      assert.equal(got.type, "command");
      assert.equal(got.event, want.event, `${want.hook} event`);
      assert.deepEqual(
        got.matcher,
        want.matcher && [...want.matcher].sort(),
        `${want.hook} matcher`,
      );
      assert.equal(got.timeout, want.timeout, `${want.hook} timeout`);
      assert.equal(
        got.command,
        `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh ${want.hook}`,
      );
    }
  });

  describe("launcher", () => {
    let tmp;
    let fakeNvm;
    let emptyBin;

    before(() => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hooks-launcher-"));
      emptyBin = path.join(tmp, "bin");
      fs.mkdirSync(emptyBin);
      // A fake nvm whose `nvm use` puts a dir holding this node on PATH.
      fakeNvm = path.join(tmp, "nvm");
      const nodeDir = path.join(fakeNvm, "node-bin");
      fs.mkdirSync(nodeDir, { recursive: true });
      fs.symlinkSync(process.execPath, path.join(nodeDir, "node"));
      fs.writeFileSync(
        path.join(fakeNvm, "nvm.sh"),
        `nvm() { PATH="${nodeDir}:$PATH"; export PATH; }\n`,
      );
    });
    after(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const bare = (extra = {}) => ({
      HOME: tmp,
      PATH: emptyBin,
      HOOKS_NO_FALLBACK: "1",
      CLAUDE_PROJECT_DIR: repoRoot,
      ...extra,
    });

    it("AC-9: the launcher finds node through nvm when PATH has none", () => {
      const r = launch(
        "secrets-guard",
        toolCall("Read", { file_path: "backend/.env" }),
        bare({ NVM_DIR: fakeNvm }),
      );
      assert.equal(r.status, 2, r.stderr);
      assert.doesNotMatch(r.stderr, /no Node 22\+ found/, "node was not found");
      assert.match(
        r.stderr,
        /^secrets-guard: backend\/\.env is a secrets file/,
        "the guard itself ran",
      );
    });

    it("AC-9: with no node, the guards fail closed and name the unlock command", () => {
      // agent-scope (docs/specs/guardrails.md) is a guard too.
      for (const hook of ["secrets-guard", "merge-guard", "agent-scope"]) {
        const r = launch(hook, toolCall("Bash", { command: "ls" }), bare());
        assert.equal(r.status, 2, `${hook}: ${r.stderr}`);
        assert.match(
          r.stderr,
          new RegExp(`^${hook}: blocked: no Node 22\\+ found`),
        );
        assert.ok(r.stderr.includes(UNLOCK), `${hook} must name: ${UNLOCK}`);
      }
    });

    it("AC-9: with no node, after-edit and stop-check allow with a warning", () => {
      for (const hook of ["after-edit", "stop-check"]) {
        const r = launch(hook, { hook_event_name: "Stop" }, bare());
        assert.equal(r.status, 0, `${hook}: ${r.stderr}`);
        assert.match(
          r.stderr,
          new RegExp(`^${hook}: skipped: no Node 22\\+ found`),
        );
      }
    });

    it("AC-9: the launcher runs with the inherited environment too", () => {
      const r = launch(
        "merge-guard",
        toolCall("Bash", { command: "gh pr merge 1" }),
        { ...cleanEnv(), CLAUDE_PROJECT_DIR: repoRoot },
      );
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /^merge-guard: merging is for a human/);
    });
  });

  it("AC-10: AGENTS.md documents the hooks, the unlock command and the limits", () => {
    const agentsMd = readText("AGENTS.md");
    const hooks = section(agentsMd, "Hooks") ?? "";
    for (const name of [
      "secrets-guard",
      "merge-guard",
      "after-edit",
      "stop-check",
    ]) {
      assert.match(
        hooks,
        new RegExp(`\`${name}\``),
        `Hooks must name \`${name}\``,
      );
    }
    assert.ok(hooks.includes(UNLOCK), "Hooks must give the unlock command");
    assert.match(hooks, /not a security boundary/i);
    assert.doesNotMatch(hooks, /planned/i, "Hooks still says planned");

    const rows = table(section(agentsMd, "Limits") ?? "");
    const stop = rows.find((r) => /stop-check/i.test(r.Limit ?? ""));
    assert.ok(stop, "Limits has no stop-check row");
    assert.equal(stop.Value, "1 block per stop");
    assert.match(stop["Where set"], /\.claude\/hooks\/stop-check\.cjs/);

    for (const want of WIRING) {
      const row = rows.find(
        (r) =>
          r.Limit?.includes(`\`${want.hook}\``) && /timeout/i.test(r.Limit),
      );
      assert.ok(row, `Limits has no ${want.hook} timeout row`);
      assert.equal(row.Value, `${want.timeout} s`, `${want.hook} timeout`);
      assert.match(row["Where set"], /\.claude\/settings\.json/);
    }
  });

  it("AC-12: skills is implemented with AC-8 recorded", () => {
    const text = readText("docs/specs/skills.md");
    assert.equal(frontmatter(text).status, "implemented");
    const row = table(section(text, "Results") ?? "").find((r) =>
      /AC-8/.test(r.AC ?? ""),
    );
    assert.ok(row, "skills Results has no AC-8 row");
    assert.match(row.Result, /✅/);
  });
});

describe("guardrails", () => {
  it("AC-6: agent-scope is registered; eight hooks in all", () => {
    const actual = registered();
    assert.equal(actual.length, 9, "number of registered hooks");
    const names = new Set(actual.map((h) => h.command?.split("run.sh ")[1]));
    assert.equal(names.size, 8, "number of distinct hooks");
    const scope = actual.find((h) => h.command?.includes("run.sh agent-scope"));
    assert.ok(scope, "agent-scope is not registered");
    assert.equal(scope.event, "PreToolUse");
    assert.deepEqual(scope.matcher, [
      "Edit",
      "MultiEdit",
      "NotebookEdit",
      "Write",
    ]);
    assert.equal(scope.timeout, 10);
    assert.equal(
      scope.command,
      '"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh agent-scope',
    );
  });
});

describe("pre-push-review", () => {
  let tmp;
  let emptyBin;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "review-launcher-"));
    emptyBin = path.join(tmp, "bin");
    fs.mkdirSync(emptyBin);
  });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const bare = () => ({
    HOME: tmp,
    PATH: emptyBin,
    HOOKS_NO_FALLBACK: "1",
    CLAUDE_PROJECT_DIR: repoRoot,
  });

  it("AC-4: settings.json wires review-record and review-gate through the launcher", () => {
    const actual = registered();
    const record = actual.find((h) =>
      h.command?.includes("run.sh review-record"),
    );
    assert.ok(record, "review-record is not registered");
    assert.equal(record.event, "SubagentStop");
    assert.deepEqual(record.matcher, ["reviewer"]);
    assert.equal(record.type, "command");
    assert.equal(
      record.command,
      '"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh review-record',
    );
    const gate = actual.find((h) => h.command?.includes("run.sh review-gate"));
    assert.ok(gate, "review-gate is not registered");
    assert.equal(gate.event, "PreToolUse");
    assert.deepEqual(gate.matcher, ["Bash"]);
    assert.equal(gate.type, "command");
    assert.equal(
      gate.command,
      '"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh review-gate',
    );
  });

  it("AC-4: .gitignore lists .claude/reviews/", () => {
    const lines = readText(".gitignore")
      .split(/\r?\n/)
      .map((l) => l.trim());
    assert.ok(
      lines.includes(".claude/reviews/"),
      ".gitignore must list .claude/reviews/",
    );
  });

  it("AC-4: with no node, review-gate fails closed", () => {
    const r = launch(
      "review-gate",
      toolCall("Bash", { command: "git push origin x" }),
      bare(),
    );
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /^review-gate: blocked: no Node 22\+ found/);
  });

  it("AC-4: with no node, review-record allows with a warning", () => {
    const r = launch(
      "review-record",
      { hook_event_name: "SubagentStop", agent_type: "reviewer" },
      bare(),
    );
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^review-record: skipped: no Node 22\+ found/);
  });

  it("AC-9: the AGENTS.md Hooks table and Limits table cover review-record and review-gate", () => {
    const agents = readText("AGENTS.md");
    const hooks = section(agents, "Hooks");
    for (const name of ["review-record", "review-gate"]) {
      assert.match(hooks, new RegExp("\\|\\s*`" + name + "`"), `${name} row`);
    }
    assert.ok(
      hooks.includes("PORTFOLIO_REVIEW_GATE=off"),
      "Hooks must name PORTFOLIO_REVIEW_GATE=off",
    );
    const limits = section(agents, "Limits");
    for (const name of ["review-record", "review-gate"]) {
      assert.match(
        limits,
        new RegExp("`" + name + "`\\s+hook timeout"),
        `${name} timeout row`,
      );
    }
  });

  it("AC-9: open-pr runs the reviewer before the push, says the push is gated, and says a fix needs a new review", () => {
    const steps = section(readText(".claude/skills/open-pr/SKILL.md"), "Steps")
      .split("\n")
      .filter((l) => /^\d+\.\s/.test(l));
    const reviewAt = steps.findIndex((l) =>
      /\b(run|launch|start)\b[^.\n]{0,40}(`reviewer`|reviewer (sub)?agent)/i.test(
        l,
      ),
    );
    const pushAt = steps.findIndex((l) => /git push/.test(l));
    assert.notEqual(reviewAt, -1, "no step runs the reviewer");
    assert.notEqual(pushAt, -1, "no step pushes");
    assert.ok(
      reviewAt < pushAt,
      `the reviewer step (${reviewAt + 1}) must come before the push step (${pushAt + 1})`,
    );
    const text = steps.join("\n");
    assert.match(text, /review-gate/);
    assert.match(
      text,
      /(fix|change|edit|commit)[^\n]*(after|following)[^\n]*review[^\n]*new review|new review[^\n]*(after|if)[^\n]*(fix|change)|needs? a new review/i,
    );
  });

  it("AC-9: the reviewer Report writes - None under an empty Blocking:", () => {
    const text = readText(".claude/agents/reviewer.md");
    const report = text.slice(text.indexOf("## Report"));
    assert.match(report, /Blocking:[^\n]*\n\s*- <[^\n]*\n/);
    assert.match(report, /(^|\n)[^\n]*- None[^\n]*/);
    assert.match(report, /None/);
    assert.match(report, /Blocking:[\s\S]*None[\s\S]*Should-fix:/);
  });
});
