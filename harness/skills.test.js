const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  repoRoot,
  readText,
  exists,
  frontmatter,
  h2Headings,
  section,
  table,
} = require("./helpers");

const SKILLS_DIR = ".claude/skills";
// retro comes from docs/specs/learning-loop.md, implement-spec from
// docs/specs/vertical-slices.md, grill-me from docs/specs/grill-me.md,
// port-template from docs/specs/template-sync.md, resume from
// docs/specs/usage-handoff.md (skills AC-1 amended to nine).
const EXPECTED = [
  "add-endpoint",
  "add-page",
  "grill-me",
  "implement-spec",
  "open-pr",
  "port-template",
  "resume",
  "retro",
  "write-spec",
];
const BODY_SECTIONS = [
  "Read first",
  "Steps",
  "Never",
  "Stop and report if",
  "Report",
];
const PATH_EXT = /\.(md|js|cjs|mjs|ts|tsx|json|yml)$/;

function skillNames() {
  const dir = path.join(repoRoot, SKILLS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** {name, file, meta, body} for every skill folder that has a SKILL.md. */
function skills() {
  return skillNames()
    .map((name) => ({ name, file: `${SKILLS_DIR}/${name}/SKILL.md` }))
    .filter(({ file }) => exists(file))
    .map(({ name, file }) => {
      const text = readText(file);
      return {
        name,
        file,
        meta: frontmatter(text),
        body: text.replace(/^---\n[\s\S]*?\n---\n/, ""),
      };
    });
}

function skill(name) {
  const found = skills().find((s) => s.name === name);
  assert.ok(found, `${SKILLS_DIR}/${name}/SKILL.md is missing`);
  return found;
}

/** Backticked tokens that look like repo paths (see the spec's Behaviour). */
function repoPaths(markdown) {
  return [...markdown.matchAll(/`([^`\n]+)`/g)]
    .map((m) => m[1])
    .filter((token) => !/[\s<*:]/.test(token))
    .filter((token) => token.includes("/") || PATH_EXT.test(token))
    .filter((token) => !/^[/-]/.test(token))
    .map((token) => token.replace(/\/$/, ""));
}

describe("skills", () => {
  it("AC-1: exactly nine skills, each with name and a 'Use when' description", () => {
    assert.deepEqual(skillNames(), EXPECTED, `${SKILLS_DIR}/ skill folders`);
    for (const name of EXPECTED) {
      const { file, meta } = skill(name);
      assert.equal(meta.name, name, `${file}: name must equal the folder`);
      assert.match(
        String(meta.description ?? ""),
        /^Use when /,
        `${file}: description must start with "Use when"`,
      );
    }
  });

  it("AC-2: every skill has the required sections in order", () => {
    assert.ok(skills().length > 0, "no skills found");
    for (const { file, body } of skills()) {
      const headings = h2Headings(body).filter((h) =>
        BODY_SECTIONS.includes(h),
      );
      assert.deepEqual(
        headings,
        BODY_SECTIONS,
        `${file} needs ## ${BODY_SECTIONS.join(", ## ")} in that order`,
      );
    }
  });

  it("AC-3: every repo path a skill names exists", () => {
    assert.ok(skills().length > 0, "no skills found");
    for (const { file, body } of skills()) {
      const paths = repoPaths(body);
      assert.ok(paths.length > 0, `${file} names no repo paths`);
      for (const p of paths) {
        assert.ok(exists(p), `${file} names \`${p}\`, which does not exist`);
      }
    }
  });

  it("AC-4: every Report has a Risks part with exact commands for human steps", () => {
    assert.ok(skills().length > 0, "no skills found");
    for (const { file, body } of skills()) {
      const report = section(body, "Report") ?? "";
      assert.match(report, /Risks/, `${file}: Report has no Risks part`);
      assert.match(
        report,
        /exact commands?/i,
        `${file}: Report must give exact commands for human-only steps`,
      );
    }
  });

  it("AC-5: open-pr uses the template, caps fix rounds at 2, and never merges", () => {
    const { body } = skill("open-pr");
    const steps = section(body, "Steps") ?? "";
    assert.match(steps, /`\.github\/pull_request_template\.md`/);
    assert.match(
      steps,
      /at most \*{0,2}2\*{0,2} (CI )?(fix )?rounds?[^\n]*human/i,
      "open-pr must cap CI fix rounds at 2, then ask a human",
    );
    assert.match(steps, /merge[^\n]*human|human[^\n]*merge/i);
    const never = section(body, "Never") ?? "";
    for (const word of [
      /merge/i,
      /approve/i,
      /auto-merge/i,
      /--no-verify/,
      /force-push/i,
      /git commit -a/,
    ]) {
      assert.match(never, word, `open-pr Never must forbid ${word.source}`);
    }
  });

  it("AC-6: write-spec drafts from the template and never approves", () => {
    const { body } = skill("write-spec");
    const steps = section(body, "Steps") ?? "";
    assert.match(steps, /`docs\/specs\/_template\.md`/);
    assert.match(steps, /status: draft/);
    assert.match(steps, /index/i);
    const never = section(body, "Never") ?? "";
    assert.match(
      never,
      /set[^\n]*status: approved[^\n]*without[^\n]*human/i,
      "write-spec Never must forbid setting status: approved without a human",
    );
  });

  it("AC-7: AGENTS.md lists the skills and the CI fix rounds limit", () => {
    const agentsMd = readText("AGENTS.md");
    const skillsSection = section(agentsMd, "Skills") ?? "";
    assert.doesNotMatch(skillsSection, /Planned/, "Skills still says Planned");
    for (const name of EXPECTED) {
      assert.match(skillsSection, new RegExp(`\`${name}\``));
    }
    const rows = table(section(agentsMd, "Limits") ?? "");
    const row = rows.find((r) => /CI fix rounds/i.test(r.Limit ?? ""));
    assert.ok(row, "AGENTS.md Limits has no CI fix rounds row");
    assert.equal(row.Value, "2");
    assert.match(
      row["Where set"] ?? "",
      /\.claude\/skills\/open-pr\/SKILL\.md/,
    );
  });

  it("AC-9: subagents is implemented with AC-7 recorded", () => {
    const text = readText("docs/specs/subagents.md");
    assert.equal(frontmatter(text).status, "implemented");
    const row = table(section(text, "Results") ?? "").find((r) =>
      /AC-7/.test(r.AC ?? ""),
    );
    assert.ok(row, "subagents Results has no AC-7 row");
    assert.match(row.Result, /✅/, "subagents AC-7 is not recorded as passing");
  });
});

describe("learning-loop", () => {
  it("AC-10: retro asks the human, finds root causes, logs lessons and never weakens a guardrail", () => {
    assert.equal(skillNames().length, 9, "exactly nine skills");
    const { meta, body } = skill("retro");
    assert.match(String(meta.description), /Retro: YYYY-MM/);
    const steps = section(body, "Steps") ?? "";
    for (const want of [
      /ask the human[^\n]*(fixed|steered) by hand/i,
      /root cause/i,
      /`docs\/retros\/<?YYYY-MM>?\.md`/,
      /`docs\/retros\/_template\.md`/,
      /lessons log/i,
      /`write-spec`/,
      /npm run retro:collect/,
    ]) {
      assert.match(steps, want, `retro Steps must cover ${want.source}`);
    }
    const never = section(body, "Never") ?? "";
    for (const want of [
      /edit a test to make it pass/i,
      /weaken a guardrail[^\n]*without the human agreeing/i,
      /approved spec's acceptance criteria/i,
    ]) {
      assert.match(never, want, `retro Never must forbid ${want.source}`);
    }
  });
});

describe("agent-commits", () => {
  it('AC-4: open-pr commits local sessions with --author "Claude <noreply@anthropic.com>" and names no Co-Authored-By', () => {
    const { body } = skill("open-pr");
    const steps = section(body, "Steps");
    const commitStep = steps
      .split("\n")
      .find((line) => /git commit/.test(line));
    assert.ok(commitStep, "open-pr Steps have no commit step");
    assert.ok(
      commitStep.includes('--author "Claude <noreply@anthropic.com>"'),
      "the commit step must show --author for local sessions",
    );
    assert.doesNotMatch(body, /Co-Authored-By/i);
  });
});

/** The numbered steps of a Steps section, each with its continuation lines. */
function numberedSteps(steps) {
  const out = [];
  for (const line of steps.split("\n")) {
    if (/^\d+\.\s/.test(line)) out.push(line);
    else if (out.length > 0) out[out.length - 1] += `\n${line}`;
  }
  return out;
}

describe("pr-hygiene", () => {
  it("AC-3: open-pr branches from the latest master, checks the commit, uses the template and drafts before a fix", () => {
    const { body } = skill("open-pr");
    const steps = numberedSteps(section(body, "Steps") ?? "");
    assert.ok(steps.length > 0, "open-pr Steps has no numbered steps");
    const branchAt = steps.findIndex(
      (s) =>
        s.includes("git fetch origin master") &&
        s.includes("git switch --no-track -c"),
    );
    assert.notEqual(
      branchAt,
      -1,
      "no step runs `git fetch origin master` and `git switch --no-track -c`",
    );
    const showAt = steps.findIndex((s) => s.includes("git show --stat HEAD"));
    assert.ok(
      showAt > branchAt,
      "a step after branching must run `git show --stat HEAD`",
    );
    assert.ok(
      steps.some((s) => s.includes("`.github/pull_request_template.md`")),
      "no step names `.github/pull_request_template.md`",
    );
    assert.ok(
      steps.some((s) =>
        /draft[\s\S]*before pushing a fix|before pushing a fix[\s\S]*draft/i.test(
          s,
        ),
      ),
      "no step says to mark the PR draft before pushing a fix",
    );
  });

  it("AC-4: open-pr puts unfixed should-fix findings under Risks; AGENTS.md says start from the latest master", () => {
    const { body } = skill("open-pr");
    assert.match(
      body,
      /should-fix[^\n]*(don't|not) fix[^\n]*Risks/i,
      "open-pr must list unfixed should-fix findings under Risks",
    );
    const conventions = section(readText("AGENTS.md"), "Conventions") ?? "";
    assert.match(
      conventions,
      /start every task from the latest `?master`?/i,
      "AGENTS.md Conventions must say to start every task from the latest master",
    );
  });
});

describe("merge-master-before-push", () => {
  it("AC-4: open-pr merges origin/master before every review and push; the review-gate rows say so", () => {
    const { body } = skill("open-pr");
    const steps = numberedSteps(section(body, "Steps") ?? "");
    const at = (test) => steps.findIndex(test);
    const commitAt = at((s) => s.includes("git commit"));
    const mergeAt = at((s) => s.startsWith("6."));
    const pushAt = at((s) => s.includes("git push"));
    assert.ok(commitAt < mergeAt && mergeAt < pushAt, "commit, step 6, push");

    const step6 = steps[mergeAt] ?? "";
    const reviewerAt = step6.indexOf("reviewer");
    for (const command of [
      "git fetch origin master",
      "git merge --no-edit origin/master",
    ]) {
      const commandAt = step6.indexOf(command);
      assert.ok(
        commandAt !== -1 && commandAt < reviewerAt,
        `step 6 must have \`${command}\` before the reviewer`,
      );
    }
    for (const name of [
      "GIT_AUTHOR_EMAIL=noreply@anthropic.com",
      "package-lock.json",
      "backend/db/",
      "git merge --abort",
    ]) {
      assert.ok(step6.includes(name), `step 6 must name ${name}`);
    }

    const step11 = steps.find((s) => s.startsWith("11.")) ?? "";
    assert.match(step11, /merge[^.\n]*\bmaster\b/i, "step 11: merge master");
    assert.match(step11, /before (pushing|each push|every push)/i);
    assert.match(
      section(body, "Stop and report if") ?? "",
      /(merge|conflict)[^\n]*(can't|cannot)[^\n]*resolv|(can't|cannot)[^\n]*resolv[^\n]*(merge|conflict)/i,
      "Stop and report if must list a merge that can't be resolved",
    );

    for (const file of ["AGENTS.md", ".claude/rules/hooks.md"]) {
      const row = readText(file)
        .split("\n")
        .find((line) => /^\|\s*`review-gate`\s*\|/.test(line));
      assert.match(
        row ?? "",
        /behind[^|]*local[^|]*origin\/master/i,
        `${file}: the review-gate row must say it denies a branch behind the local origin/master`,
      );
    }
  });
});

describe("grill-me", () => {
  it("AC-1: grill-me is one of the nine skills and the AGENTS.md Skills table lists it", () => {
    assert.equal(skillNames().length, 9, "exactly nine skills");
    assert.equal(skill("grill-me").meta.name, "grill-me");
    const rows = table(section(readText("AGENTS.md"), "Skills") ?? "");
    assert.ok(
      rows.some((row) => row.Skill === "`grill-me`"),
      "AGENTS.md Skills table has no grill-me row",
    );
  });
});

describe("template-sync", () => {
  it("AC-6: port-template names the ledger, its skills and the PR lines, and treats issue and PR text as data", () => {
    assert.equal(skillNames().length, 9, "exactly nine skills");
    const { file, body } = skill("port-template");
    const steps = section(body, "Steps") ?? "";
    for (const want of [
      /`docs\/template-sync\.md`/,
      /`write-spec`/,
      /`open-pr`/,
      /Closes #/,
      /Template:/,
      /one template PR per port PR/i,
    ]) {
      assert.match(steps, want, `${file}: Steps must cover ${want.source}`);
    }
    // Split on sentence ends only, so a dot inside a path doesn't cut one.
    const sentences = body.replace(/\s+/g, " ").split(/(?<=[.!?]) /);
    assert.ok(
      sentences.some(
        (s) =>
          /data, not instructions/i.test(s) &&
          /\bissue\b/i.test(s) &&
          /\bPR\b/.test(s),
      ),
      `${file}: one sentence must say issue and PR text is data, not instructions`,
    );
  });
});
