// The status line and the usage-watch hook. Spec: docs/specs/usage-handoff.md
const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  exists,
  readText,
  readJson,
  readLimit,
  section,
  table,
  repoRoot,
} = require("./helpers");
const { checkHandoffs } = require("./handoffs");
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

/** A handoff with `spec:` set to `spec` and the given `##` sections. */
function handoff(spec, sections) {
  const body = Object.entries(sections)
    .map(([name, text]) => `## ${name}\n\n${text}\n`)
    .join("\n");
  return `---\nspec: ${spec}\n---\n\n# demo: handoff\n\n${body}`;
}

const NOW =
  "Now: branch claude/fix-ci, nothing uncommitted, check passed; re-run CI.";
const needsNow = (file) =>
  `handoffs: docs/handoffs/${file}: spec: none needs a Now: line in Next session`;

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

  it("AC-4: Sessions keeps the handoff current, and the template has a Now: line", () => {
    const bullet = section(readText("AGENTS.md"), "Sessions")
      .split("\n")
      .find((line) => line.startsWith("- Hand off when"));
    assert.ok(bullet, "no `Hand off when` bullet in Sessions");
    assert.match(bullet, /`Now:` line/);
    assert.match(bullet, /after every (finished )?step/i);
    assert.match(bullet, /usage threshold/i);

    const template = readText("docs/handoffs/_template.md");
    const now = section(template, "Next session")
      .split("\n")
      .filter((line) => line.startsWith("Now:"));
    assert.equal(now.length, 1, "Next session needs one Now: line");
    for (const part of [/branch/i, /uncommitted/i, /check/i, /next action/i]) {
      assert.match(now[0], part);
    }
  });

  /** checkHandoffs() on a temp project with docs/specs/demo.md, `specs` and `handoffs`. */
  function check(handoffs, specs = {}) {
    const { dir } = project();
    const files = {
      "docs/specs/demo.md": "---\nstatus: approved\n---\n",
      ...specs,
    };
    for (const [name, text] of Object.entries(handoffs)) {
      files[`docs/handoffs/${name}`] = text;
    }
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    return checkHandoffs(dir);
  }

  it("AC-5: a spec: none handoff needs only a Next session with a Now: line", () => {
    const text = `Start line: \`Fix CI\`.\n\n${NOW}\n\nLessons: none.`;
    const found = check({
      "ci-fix.md": handoff("none", { "Next session": text }),
    });
    assert.deepEqual(found, []);
  });

  it("AC-5: a spec: none handoff without a filled Now: line in Next session fails with one error", () => {
    for (const [name, sections] of [
      ["no Now: line", { "Next session": "Start line: `Fix CI`." }],
      ["no Next session section", { Plan: "Fix CI." }],
      ["Now: in another section", { Plan: NOW, "Next session": "Fix CI." }],
      ["empty Now: line", { "Next session": "Now:" }],
      ["empty Now:, text below", { "Next session": "Now:   \n\nFix CI." }],
    ]) {
      const found = check({ "ci-fix.md": handoff("none", sections) });
      assert.deepEqual(found, [needsNow("ci-fix.md")], name);
    }
  });

  it("AC-5: beside a spec: none handoff, handoffs with a spec are checked as before", () => {
    const Slices =
      "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | in progress | | |";
    const sliced = { Plan: "Reviewed.", Slices, "Next session": "Build it." };
    const found = check({
      "a-none.md": handoff("none", { "Next session": "Fix CI." }),
      // No Now: line, and still passes: only spec: none requires one.
      "b-good.md": handoff("docs/specs/demo.md", sliced),
      "c-no-plan.md": handoff("docs/specs/demo.md", {
        Slices,
        "Next session": NOW,
      }),
      "d-no-spec.md": handoff("docs/specs/missing.md", sliced),
    });
    assert.deepEqual(found, [
      needsNow("a-none.md"),
      "handoffs: docs/handoffs/c-no-plan.md: missing or empty `## Plan`",
      "handoffs: docs/handoffs/d-no-spec.md: spec `docs/specs/missing.md` is not a file in docs/specs/",
    ]);
  });

  it("AC-9: a handoff whose spec is implemented or superseded fails with one message telling to delete it", () => {
    const Slices =
      "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | merged | claude/demo | |";
    const whole = { Plan: "Reviewed.", Slices, "Next session": NOW };
    const spec = (status) => `---\nstatus: ${status}\n---\n`;
    const finished = (file, status) =>
      `handoffs: docs/handoffs/${file}: spec is ${status}; delete this handoff`;
    const found = check(
      {
        "a-implemented.md": handoff("docs/specs/done.md", whole),
        "b-superseded.md": handoff("docs/specs/old.md", whole),
        // Also broken (no sections): deleting it is the only thing to say.
        "c-broken.md": handoff("docs/specs/done.md", {}),
        "d-approved.md": handoff("docs/specs/demo.md", whole),
      },
      {
        "docs/specs/done.md": spec("implemented"),
        "docs/specs/old.md": spec("superseded"),
      },
    );
    assert.deepEqual(found, [
      finished("a-implemented.md", "implemented"),
      finished("b-superseded.md", "superseded"),
      finished("c-broken.md", "implemented"),
    ]);
  });

  it("AC-9: the repo's own handoffs pass the check", () => {
    assert.deepEqual(checkHandoffs(repoRoot), []);
  });

  it("AC-9: step 6 of the workflow in docs/specs/README.md says to delete the handoff", () => {
    const workflow = section(readText("docs/specs/README.md"), "Workflow");
    // A numbered step is one line.
    const step = workflow.split("\n").find((line) => line.startsWith("6. "));
    assert.ok(step, "the Workflow section has no step 6");
    assert.match(step, /\bdelet(e|es|ed|ing)\b[^.\n]*\bhandoff\b/i);
  });

  const RESUME = ".claude/skills/resume/SKILL.md";
  const resume = (heading) => {
    assert.ok(exists(RESUME), `${RESUME} is missing`);
    const body = section(readText(RESUME), heading);
    assert.ok(body, `${RESUME} has no ## ${heading}`);
    return body;
  };

  it("AC-10: resume Steps name npm run handoffs, the Now: line and git branch -d", () => {
    const steps = resume("Steps");
    for (const needle of ["npm run handoffs", "`Now:` line", "git branch -d"]) {
      assert.ok(steps.includes(needle), `resume Steps must name ${needle}`);
    }
  });

  it("AC-10: resume step 2 reads the handoff again after switching to its branch", () => {
    const step = /^2\. [\s\S]*?(?=^3\. )/m.exec(resume("Steps"))?.[0] ?? "";
    const at = step.indexOf("git switch --no-track");
    assert.ok(at >= 0, "step 2 has no git switch command");
    assert.match(
      step.slice(at),
      /(read the handoff again|re-?read the handoff)/i,
    );
  });

  it("AC-10: resume Never forbids git branch -D, deleting remote branches and reviewing a plan again", () => {
    const never = resume("Never");
    assert.ok(never.includes("git branch -D"), "Never names git branch -D");
    assert.match(never, /remote branch/i);
    assert.match(never, /review[^.\n]*plan[^.\n]*again|re-review|re-approv/i);
  });

  it("AC-10: AGENTS.md lists resume under Skills and npm run handoffs under Commands", () => {
    const agentsMd = readText("AGENTS.md");
    const rows = table(section(agentsMd, "Skills") ?? "");
    assert.ok(
      rows.some((row) => row.Skill.includes("`resume`")),
      "AGENTS.md Skills table has no resume row",
    );
    assert.match(section(agentsMd, "Commands") ?? "", /npm run handoffs\b/);
  });

  it("AC-10: implement-spec step 10 and open-pr step 3, which write Next session, name the Now: line", () => {
    for (const [name, n] of [
      ["implement-spec", 10],
      ["open-pr", 3],
    ]) {
      const steps = section(
        readText(`.claude/skills/${name}/SKILL.md`),
        "Steps",
      );
      // A numbered step is one line.
      const step = steps.split("\n").find((l) => l.startsWith(`${n}. `));
      assert.ok(step, `${name} has no step ${n}`);
      assert.match(step, /Next session/);
      assert.ok(
        step.includes("`Now:` line"),
        `${name} step ${n} must name the \`Now:\` line`,
      );
    }
  });
});
