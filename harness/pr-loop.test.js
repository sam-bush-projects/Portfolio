const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  repoRoot,
  readText,
  readJson,
  readYaml,
  exists,
  h2Headings,
  section,
  table,
} = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const WORKFLOW = ".github/workflows/ai-review.yml";
const SCRIPT = "scripts/pr-spec-path.mjs";
const RULESET = ".github/rulesets/master.json";
const ACTIONS_APP_ID = 15368;
const ALLOWED_TOOLS = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(gh pr diff:*)",
  "Bash(gh pr comment:*)",
];
const SKIP_NOTICE =
  "AI review skipped: add an ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN repository secret";

function workflow() {
  assert.ok(exists(WORKFLOW), `${WORKFLOW} is missing`);
  return readYaml(WORKFLOW);
}

function job() {
  const jobs = Object.values(workflow().jobs ?? {});
  assert.equal(jobs.length, 1, "ai-review.yml must have exactly one job");
  return jobs[0];
}

function reviewStep() {
  const step = (job().steps ?? []).find((s) =>
    /^anthropics\/claude-code-action@/.test(s.uses ?? ""),
  );
  assert.ok(step, "no anthropics/claude-code-action step");
  return step;
}

/** Split claude_args into words, honouring double and single quotes. */
function claudeArgs(text) {
  return [...String(text).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    (m) => m[1] ?? m[2] ?? m[3],
  );
}

function argValue(args, name) {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

describe("pr-loop", () => {
  it("AC-1: ai-review runs only when the ai-review label is added to a non-draft, same-repo PR to master, with a timeout and least permissions", () => {
    const wf = workflow();
    const on = wf.on ?? wf[true];
    assert.deepEqual(Object.keys(on), ["pull_request"], "only pull_request");
    assert.deepEqual(on.pull_request.types, ["labeled"]);
    assert.deepEqual(on.pull_request.branches, ["master"]);
    const j = job();
    assert.match(j.if, /github\.event\.label\.name == 'ai-review'/);
    assert.match(j.if, /github\.event\.pull_request\.draft == false/);
    assert.match(
      j.if,
      /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
    );
    assert.equal(j["timeout-minutes"], 10);
    const perms = j.permissions ?? wf.permissions;
    assert.deepEqual(perms, {
      contents: "read",
      "pull-requests": "write",
      "id-token": "write",
    });
    const concurrency = wf.concurrency ?? j.concurrency;
    assert.match(
      String(concurrency?.group),
      /github\.event\.pull_request\.number/,
    );
    assert.equal(concurrency?.["cancel-in-progress"], true);
  });

  it("AC-2: PR text reaches only the spec-path script, through env", () => {
    const steps = job().steps ?? [];
    for (const step of steps) {
      if (step.run) {
        assert.doesNotMatch(
          step.run,
          /\$\{\{\s*github\.event\./,
          `step "${step.name}" interpolates event data into a script`,
        );
      }
    }
    const bodyUsers = steps.filter((s) =>
      JSON.stringify(s).includes("github.event.pull_request.body"),
    );
    assert.equal(bodyUsers.length, 1, "exactly one step may read the PR body");
    const [specStep] = bodyUsers;
    assert.match(
      String(Object.values(specStep.env ?? {}).join(" ")),
      /github\.event\.pull_request\.body/,
      "the PR body must arrive through env",
    );
    assert.match(specStep.run ?? "", new RegExp(`node ${SCRIPT}`));
    const prompt = String(reviewStep().with?.prompt ?? "");
    assert.doesNotMatch(prompt, /github\.event\./, "prompt uses event data");
    assert.match(prompt, /steps\.spec\.outputs\.path/);
  });

  it("AC-3: the reviewer has a turn cap, a read-only tool list and the reviewer agent", () => {
    const withs = reviewStep().with ?? {};
    const args = claudeArgs(withs.claude_args);
    assert.equal(argValue(args, "--max-turns"), "30");
    assert.equal(argValue(args, "--model"), "opus");
    const tools = String(argValue(args, "--allowedTools") ?? "")
      .split(",")
      .map((t) => t.trim());
    assert.deepEqual(tools, ALLOWED_TOOLS);
    const prompt = String(withs.prompt ?? "");
    assert.match(prompt, /\.claude\/agents\/reviewer\.md/);
    assert.match(prompt, /exactly one comment/i);
  });

  it("AC-4: without a secret the job skips the review and stays green", () => {
    const steps = job().steps ?? [];
    const gate = steps.find((s) => s.id === "gate");
    assert.ok(gate, "no step with id: gate");
    assert.ok(
      JSON.stringify(gate).includes(SKIP_NOTICE),
      "the gate must print the skip notice",
    );
    const after = steps.slice(steps.indexOf(gate) + 1);
    assert.ok(after.length >= 3, "checkout, spec and review follow the gate");
    for (const step of after) {
      assert.match(
        String(step.if ?? ""),
        /steps\.gate\.outputs\.enabled == 'true'/,
        `step "${step.name ?? step.uses}" must be skipped without a secret`,
      );
    }
    assert.notEqual(job()["continue-on-error"], false);
  });

  describe("spec path", () => {
    const cases = [
      [
        "names an existing spec",
        "Spec: docs/specs/hooks.md (approved)",
        "docs/specs/hooks.md",
      ],
      ["no spec", "Fixes a typo.", "none"],
      ["path traversal", "Spec: docs/specs/../testing.md", "none"],
      ["deep traversal", "Spec: docs/specs/../../AGENTS.md", "none"],
      ["the index", "See docs/specs/README.md", "none"],
      ["the template", "docs/specs/_template.md", "none"],
      ["a missing spec", "Spec: docs/specs/missing.md", "none"],
      ["upper case", "Spec: docs/specs/Hooks.md", "none"],
      ["injection only", "$(rm -rf /) `whoami` ${{ secrets.X }}", "none"],
      [
        "first valid of several",
        "docs/specs/README.md then docs/specs/skills.md and docs/specs/hooks.md",
        "docs/specs/skills.md",
      ],
    ];
    for (const [label, body, expected] of cases) {
      it(`AC-5: pr-spec-path: ${label} → ${expected}`, () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-path-"));
        const output = path.join(dir, "out");
        try {
          const r = spawnSync(process.execPath, [path.join(repoRoot, SCRIPT)], {
            cwd: repoRoot,
            encoding: "utf8",
            env: { ...cleanEnv(), PR_BODY: body, GITHUB_OUTPUT: output },
          });
          assert.equal(r.status, 0, r.stderr);
          assert.equal(fs.readFileSync(output, "utf8"), `path=${expected}\n`);
          const printed = r.stdout + r.stderr;
          for (const secretish of ["rm -rf", "whoami", "secrets.X"]) {
            assert.ok(!printed.includes(secretish), "PR body text was printed");
          }
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
    }
  });

  it("AC-6: CODEOWNERS names only @sbush92, with a catch-all line", () => {
    const lines = readText(".github/CODEOWNERS")
      .split("\n")
      .map((l) => l.replace(/#.*$/, "").trim())
      .filter(Boolean);
    assert.ok(lines.length > 0, "CODEOWNERS is empty");
    assert.ok(
      lines.some((l) => l.split(/\s+/)[0] === "*"),
      "no * line",
    );
    for (const line of lines) {
      const [, ...owners] = line.split(/\s+/);
      assert.deepEqual(owners, ["@sbush92"], `bad owners on: ${line}`);
    }
  });

  it("AC-7: the master ruleset requires PRs, signatures and the three CI jobs", () => {
    assert.ok(exists(RULESET), `${RULESET} is missing`);
    const rs = readJson(RULESET);
    assert.equal(rs.target, "branch");
    assert.equal(rs.enforcement, "active");
    assert.deepEqual(rs.conditions?.ref_name?.include, ["~DEFAULT_BRANCH"]);
    assert.deepEqual(rs.bypass_actors ?? [], []);
    const rules = Object.fromEntries(rs.rules.map((r) => [r.type, r]));
    for (const type of [
      "deletion",
      "non_fast_forward",
      "required_signatures",
      "pull_request",
      "required_status_checks",
    ]) {
      assert.ok(rules[type], `rule ${type} is missing`);
    }
    const pr = rules.pull_request.parameters;
    assert.equal(pr.required_approving_review_count, 0);
    assert.deepEqual([...pr.allowed_merge_methods].sort(), ["merge", "squash"]);

    const jobNames = ["check", "integration", "e2e"].flatMap((name) =>
      Object.keys(readYaml(`.github/workflows/${name}.yml`).jobs),
    );
    // Without this trigger, a PR in the merge queue waits for the check forever.
    for (const name of ["check", "integration", "e2e"]) {
      const on = readYaml(`.github/workflows/${name}.yml`).on;
      assert.ok("merge_group" in on, `${name}.yml does not run on merge_group`);
    }
    const checks =
      rules.required_status_checks.parameters.required_status_checks;
    assert.deepEqual(checks.map((c) => c.context).sort(), [...jobNames].sort());
    for (const c of checks) {
      assert.equal(c.integration_id, ACTIONS_APP_ID, `${c.context} app`);
    }
  });

  it("AC-8: AGENTS.md and open-pr describe the PR loop and its limits", () => {
    const agentsMd = readText("AGENTS.md");
    const prs = section(agentsMd, "Pull requests") ?? "";
    assert.match(prs, /ai-review\.yml/);
    // The detail moved out of AGENTS.md (context-budget slice 3).
    const rules = readText(".claude/rules/pr.md");
    assert.match(rules, /CODEOWNERS/);
    assert.match(rules, /\.github\/rulesets\/master\.json/);
    assert.ok(
      readText("docs/setup.md").includes(
        "gh api -X POST repos/sam-bush-projects/Portfolio/rulesets --input .github/rulesets/master.json",
      ),
      "docs/setup.md must give the ruleset command",
    );
    assert.doesNotMatch(prs, /planned/i);

    const rows = table(section(agentsMd, "Limits") ?? "");
    const turns = rows.find((r) => /AI reviewer `--max-turns`/.test(r.Limit));
    assert.ok(turns, "Limits has no AI reviewer --max-turns row");
    assert.equal(turns.Value, "30");
    assert.match(turns["Where set"], /\.github\/workflows\/ai-review\.yml/);
    const timeout = rows.find((r) => /AI review job timeout/.test(r.Limit));
    assert.ok(timeout, "Limits has no AI review job timeout row");
    assert.equal(timeout.Value, `${job()["timeout-minutes"]} min`);

    const openPr = readText(".claude/skills/open-pr/SKILL.md");
    assert.doesNotMatch(openPr, /until then there is none/i);
  });
});

const PR_TEMPLATE = ".github/pull_request_template.md";
const PR_TEMPLATE_HEADINGS = [
  "What changed and why",
  "Spec",
  "Acceptance criteria",
  "Commands run",
  "Risks",
  "Reviewer checklist",
];

/** The template's example `Spec:` line, or undefined. */
function templateSpecLine() {
  const spec = section(readText(PR_TEMPLATE), "Spec") ?? "";
  return spec.split("\n").find((line) => /^Spec: docs\/specs\//.test(line));
}

describe("pr-hygiene", () => {
  it("AC-1: the PR template has the six headings in order, a Spec: line and an AC / Proved by / Status table", () => {
    assert.ok(exists(PR_TEMPLATE), `${PR_TEMPLATE} is missing`);
    const text = readText(PR_TEMPLATE);
    assert.deepEqual(h2Headings(text), PR_TEMPLATE_HEADINGS);
    assert.match(
      section(text, "Spec") ?? "",
      /^Spec: docs\/specs\//m,
      "the Spec section has no `Spec: docs/specs/` line",
    );
    const headerLine = (section(text, "Acceptance criteria") ?? "")
      .split("\n")
      .find((line) => /^\s*\|/.test(line));
    assert.ok(headerLine, "the Acceptance criteria section has no table");
    const cells = headerLine
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim());
    assert.deepEqual(cells, ["AC", "Proved by", "Status"]);
  });

  it("AC-2: the template's Spec: line, with a real slug, resolves through pr-spec-path", () => {
    const line = templateSpecLine();
    assert.ok(line, `${PR_TEMPLATE} has no example \`Spec: docs/specs/\` line`);
    const body = line.replace(/<[^>]*>/g, "pr-hygiene");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-path-"));
    const output = path.join(dir, "out");
    try {
      const r = spawnSync(process.execPath, [path.join(repoRoot, SCRIPT)], {
        cwd: repoRoot,
        encoding: "utf8",
        env: { ...cleanEnv(), PR_BODY: body, GITHUB_OUTPUT: output },
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(
        fs.readFileSync(output, "utf8"),
        "path=docs/specs/pr-hygiene.md\n",
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("AC-6: the agent ticks what it has checked, and the last item only once the PR is queued", () => {
    const checklist = section(readText(PR_TEMPLATE), "Reviewer checklist");
    const comment = checklist.split("\n").find((l) => l.startsWith("<!--"));
    assert.ok(comment, "the template's checklist has no comment");
    assert.match(comment, /agent ticks each item it has checked itself/);
    assert.match(comment, /leaves the rest empty with a short reason/);
    assert.match(comment, /last one stays empty until the PR is queued/);

    const skill = readText(".claude/skills/open-pr/SKILL.md");
    const steps = section(skill, "Steps").split(/^(?=\d+\. )/m);
    const step = (n) => steps.find((s) => s.startsWith(`${n}. `)) ?? "";
    const inOrder = (text, first, second, message) => {
      const [a, b] = [text.search(first), text.search(second)];
      assert.ok(a !== -1 && b > a, message);
    };

    assert.match(step(8), /Tick[^.]*each item[^.]*checked yourself/);
    assert.match(step(8), /Leave an item empty, with a short reason/);
    assert.match(step(8), /Leave the last item[^.]*empty/);

    assert.match(step(12), /always untick the last item/);
    inOrder(
      step(12),
      /go through[^.]*checklist again/,
      /mark it ready/,
      "step 12 goes through the list before marking the PR ready",
    );

    assert.match(step(13), /go through the checklist as in step 12/);

    inOrder(
      step(16),
      /npm run pr:queue -- <n>/,
      /Once it exits 0 and reports the PR queued[^.]*tick the last item/,
      "step 16 ticks the last item after queueing",
    );

    assert.match(
      section(skill, "Never"),
      /^- Tick a checklist item you have not checked yourself/m,
    );
  });
});

describe("pre-push-review", () => {
  it("AC-11: ai-review.yml triggers only on the labeled event and its job requires the ai-review label", () => {
    const wf = workflow();
    const on = wf.on ?? wf[true];
    assert.deepEqual(Object.keys(on), ["pull_request"]);
    assert.deepEqual(on.pull_request.types, ["labeled"]);
    assert.deepEqual(on.pull_request.branches, ["master"]);
    const j = job();
    assert.match(j.if, /github\.event\.label\.name == 'ai-review'/);
    assert.match(j.if, /github\.event\.pull_request\.draft == false/);
    assert.match(
      j.if,
      /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
    );
  });

  it("AC-11: AGENTS.md Pull requests says review runs in session by default and the CI reviewer is opt-in", () => {
    const text = section(readText("AGENTS.md"), "Pull requests");
    assert.ok(text, "AGENTS.md has no Pull requests section");
    assert.match(text, /in session/i);
    assert.match(text, /default/i);
    assert.match(text, /opt-in/i);
    assert.match(text, /`ai-review`/);
    assert.ok(
      readText("docs/setup.md").includes("gh label create ai-review"),
      "docs/setup.md must give gh label create ai-review",
    );
  });

  it("AC-11: open-pr says the CI review runs only when the human adds the ai-review label", () => {
    const text = readText(".claude/skills/open-pr/SKILL.md");
    assert.match(
      text,
      /(only|opt-in)[^\n]*`?ai-review`? label|`?ai-review`? label[^\n]*(only|opt-in)|human adds[^\n]*`?ai-review`?/i,
    );
    assert.match(text, /human/i);
  });
});
