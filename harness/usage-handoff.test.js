// The status line and the usage-watch hook. Spec: docs/specs/usage-handoff.md
const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { readText, readJson, readLimit } = require("./helpers");
const { HOOKS_DIR, runHook } = require("./hook-run");

const FUTURE = Date.UTC(2099, 0, 5, 22, 0) / 1000; // 2099-01-05 22:00 UTC
const soon = () => Math.floor(Date.now() / 1000) + 3600;
const win = (pct, at = FUTURE) => ({ used_percentage: pct, resets_at: at });
const status = (rate_limits) => ({
  model: { display_name: "Test Model" },
  rate_limits,
});
const run = (dir, name, input) =>
  runHook(name, input, { projectDir: dir, cwd: dir });
const read = (file) => fs.readFileSync(file, "utf8");
const ok = (r, out = r.stdout) => {
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, out, r.stderr);
};
const silent = (r) => ok(r, "");
const hookOutput = (r) => {
  assert.ok(r.status === 0 && r.stdout, `no hook output\n${r.stderr}`);
  return JSON.parse(r.stdout).hookSpecificOutput;
};
const warnings = (r) =>
  hookOutput(r).additionalContext.match(/^usage-watch:/gm).length;

describe("usage-handoff", () => {
  const tmpDirs = [];
  after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true })));

  /** A temp project; `threshold: null` leaves the Limits row out. */
  function project(threshold = 85) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "usage-"));
    tmpDirs.push(dir);
    fs.mkdirSync(path.join(dir, ".claude"));
    const table = "## Limits\n\n| Limit | Value |\n| --- | --- |\n";
    const row = threshold && `| Usage handoff threshold | ${threshold} |\n`;
    fs.writeFileSync(path.join(dir, "AGENTS.md"), table + (row ?? ""));
    const file = path.join(dir, ".claude", "usage.json");
    const usage = (windows) =>
      fs.writeFileSync(file, JSON.stringify({ at: 1, ...windows }));
    const watch = (session_id = "a", event = "PostToolUse", extra = {}) => {
      const input = { session_id, hook_event_name: event, ...extra };
      return run(dir, "usage-watch", input);
    };
    return { dir, file, usage, watch };
  }

  it("AC-1: statusline saves the windows it is given to .claude/usage.json and prints them", () => {
    const { dir, file } = project();
    const one = run(dir, "statusline", status({ five_hour: win(23.5) }));
    ok(one, "Test Model · 5h 24%\n");
    const saved = JSON.parse(read(file));
    assert.deepEqual(saved.five_hour, win(23.5));
    assert.ok(!("seven_day" in saved), "no seven_day key");

    const two = { five_hour: win(23), seven_day: win(41) };
    ok(run(dir, "statusline", status(two)), "Test Model · 5h 23% · 7d 41%\n");
    assert.deepEqual(JSON.parse(read(file)).seven_day, win(41));
  });

  it("AC-1: without a five_hour or seven_day window, statusline prints the model and writes nothing", () => {
    for (const limits of [undefined, { spend_limit: win(99) }]) {
      const { dir, file } = project();
      ok(run(dir, "statusline", status(limits)), "Test Model\n");
      assert.equal(fs.existsSync(file), false);
      fs.writeFileSync(file, "old");
      ok(run(dir, "statusline", status(limits)), "Test Model\n");
      assert.equal(read(file), "old");
    }
  });

  it("AC-1: statusline exits 0 with empty stdout on bad input, and when no node is found", () => {
    const { dir } = project();
    silent(run(dir, "statusline", "not json"));

    // No node: an empty PATH and HOME, and no fallback locations.
    const env = { HOME: dir, PATH: dir, HOOKS_NO_FALLBACK: "1" };
    const launcher = [path.join(HOOKS_DIR, "run.sh"), "statusline"];
    const bare = spawnSync("/bin/sh", launcher, {
      input: JSON.stringify(status({ five_hour: win(50) })),
      encoding: "utf8",
      env: { ...env, CLAUDE_PROJECT_DIR: dir },
      timeout: 60_000,
    });
    silent(bare);
  });

  it("AC-2: at 87% usage-watch tells the model to hand off, naming the event it ran on", () => {
    for (const event of ["PostToolUse", "UserPromptSubmit"]) {
      const p = project();
      p.usage({ five_hour: win(87) });
      assert.deepEqual(hookOutput(p.watch("a", event)), {
        hookEventName: event,
        additionalContext:
          "usage-watch: 5-hour limit at 87% (resets 2099-01-05 22:00 UTC). Finish the current step, " +
          "update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the " +
          "session. Commit and push only as AGENTS.md Boundaries allow.",
      });
    }
  });

  it("AC-2: it warns once per session per window; a subagent is silent and uses up no warning", () => {
    const p = project();
    const reset = soon();
    p.usage({ five_hour: win(87, reset) });
    silent(p.watch("a", "PostToolUse", { agent_id: "agent-1" }));
    assert.equal(warnings(p.watch("a")), 1);
    silent(p.watch("a"));
    silent(p.watch("a", "UserPromptSubmit"));
    assert.equal(warnings(p.watch("b")), 1);
    silent(p.watch("a"));
    p.usage({ five_hour: win(87, reset + 18_000) });
    assert.equal(warnings(p.watch("a")), 1);
  });

  it("AC-2: the Limits row sets the threshold (85 without one), and both windows share one reply", () => {
    for (const [threshold, used, count] of [
      [85, 84, 0],
      [85, 85, 1],
      [90, 87, 0],
      [null, 84, 0],
      [null, 85, 1],
    ]) {
      const p = project(threshold);
      p.usage({ five_hour: win(used) });
      if (count === 0) silent(p.watch());
      else assert.equal(warnings(p.watch()), count);
    }
    const p = project();
    p.usage({ five_hour: win(87), seven_day: win(95) });
    assert.equal(warnings(p.watch()), 2);
  });

  it("AC-2: a past window, no file or a corrupt file prints nothing and exits 0", () => {
    const p = project();
    silent(p.watch());
    fs.writeFileSync(p.file, "{ not json");
    silent(p.watch());
    p.usage({ five_hour: win(99, soon() - 7200) });
    silent(p.watch());
  });

  it("AC-3: the status line, the hook, the ignored files and the threshold are configured", () => {
    const settings = readJson(".claude/settings.json");
    const command = (name) =>
      `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh ${name}`;
    assert.equal(settings.statusLine?.type, "command");
    assert.equal(settings.statusLine.command, command("statusline"));
    for (const event of ["UserPromptSubmit", "PostToolUse"]) {
      const group = (settings.hooks[event] ?? []).find((g) =>
        g.hooks.some((h) => h.command === command("usage-watch")),
      );
      assert.ok(group, `${event} does not run usage-watch`);
      assert.ok(["", "*"].includes(group.matcher ?? ""), `${event} matcher`);
    }
    const ignored = readText(".gitignore").split("\n");
    assert.ok(ignored.includes(".claude/usage.json"));
    assert.ok(ignored.includes(".claude/usage-warned.json"));
    const limit = readLimit(readText("AGENTS.md"), "Usage handoff threshold");
    assert.equal(limit, 85);
  });
});
