const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText, readJson, readYaml, section, table } = require("./helpers");

const SETTINGS = ".claude/settings.json";

const DOMAINS = [
  "registry.npmjs.org",
  "github.com",
  "api.github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
];
const EXCLUDED = [
  "docker *",
  "git push *",
  "git fetch *",
  "git pull *",
  "npm install *",
  "npm ci *",
  "npm run test:int *",
  "npm run test:e2e *",
  "npm run db:test:up *",
  "npm run db:test:down *",
  "npm start *",
  "npm run preview *",
  "npm run pr:queue *",
  "gh *",
];
const ENV_VARS = [
  "ANTHROPIC_API_KEY",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "GITHUB_MCP_TOKEN",
  "NPM_TOKEN",
];
const CRED_FILES = ["backend/.env", "~/.config/gh", "~/.aws", "~/.npmrc"];
const ALLOW = [
  "Bash(npm run check)",
  "Bash(npm run format)",
  "Bash(npm run lint)",
  "Bash(npm run typecheck)",
  "Bash(npm test)",
  "Bash(npm run build)",
  "Bash(git status *)",
  "Bash(git diff *)",
  "Bash(git log *)",
  "Bash(git show *)",
];
const ASK_PATHS = [
  ".claude/settings.json",
  ".claude/hooks/**",
  ".claude/agents/**",
  ".claude/skills/**",
  ".github/workflows/**",
  ".github/rulesets/**",
  ".github/CODEOWNERS",
  ".githooks/**",
  ".mcp.json",
  "backend/db/**",
];
const SECRET_PATTERNS = [
  "**/.env",
  "**/.env.local",
  "**/.env.*.local",
  "**/.env.production",
  "**/.env.development",
  "**/.env.test",
];
const DENY_BASH = [
  "Bash(gh pr merge *)",
  "Bash(gh pr review * --approve*)",
  "Bash(git push --force*)",
  "Bash(git push -f *)",
];

const settings = () => readJson(SETTINGS);
const sandbox = () => settings().sandbox ?? {};
const permissions = () => settings().permissions ?? {};
const sorted = (a) => [...a].sort();

/** Does a `Bash(...)`-style pattern (trailing ` *` = any args) match? */
function commandMatches(pattern, command) {
  if (pattern.endsWith(" *")) {
    const prefix = pattern.slice(0, -2);
    return command === prefix || command.startsWith(`${prefix} `);
  }
  return pattern === command;
}

/** Split claude_args into words, honouring quotes. */
function words(text) {
  return [...String(text).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    (m) => m[1] ?? m[2] ?? m[3],
  );
}

describe("guardrails", () => {
  it("AC-1: the sandbox is on, fails closed and allows only npm and GitHub hosts", () => {
    const sb = sandbox();
    assert.equal(sb.enabled, true);
    assert.equal(sb.failIfUnavailable, true);
    assert.equal(sb.allowUnsandboxedCommands, false);
    assert.equal(sb.filesystem?.allowWrite, undefined, "no extra write paths");
    assert.equal(sb.filesystem?.disabled, undefined);
    assert.equal(sb.network?.strictAllowlist, undefined, "other hosts prompt");
    assert.deepEqual(sorted(sb.network?.allowedDomains ?? []), sorted(DOMAINS));
    assert.equal(sb.autoAllowBashIfSandboxed, undefined);
  });

  it("AC-2: only the listed commands run outside the sandbox", () => {
    const excluded = sandbox().excludedCommands ?? [];
    assert.deepEqual(sorted(excluded), sorted(EXCLUDED));
    for (const command of ["npm run check", "npm test", "git commit -F msg"]) {
      assert.ok(
        !excluded.some((p) => commandMatches(p, command)),
        `${command} must stay sandboxed`,
      );
    }
  });

  it("AC-3: sandboxed commands can't see the tokens or read the credential files", () => {
    const creds = sandbox().credentials ?? {};
    const vars = creds.envVars ?? [];
    const files = creds.files ?? [];
    assert.deepEqual(sorted(vars.map((v) => v.name)), sorted(ENV_VARS));
    assert.deepEqual(sorted(files.map((f) => f.path)), sorted(CRED_FILES));
    for (const entry of [...vars, ...files]) {
      assert.equal(entry.mode, "deny", JSON.stringify(entry));
    }
    assert.ok(
      !files.some((f) => /(^|\/)\.ssh(\/|$)/.test(f.path)),
      "~/.ssh must stay readable for commit signing",
    );
  });

  it("AC-4: permission rules allow checks, ask for harness edits and deny secrets and merges", () => {
    const p = permissions();
    assert.equal(p.disableBypassPermissionsMode, "disable");
    assert.deepEqual(sorted(p.allow ?? []), sorted(ALLOW));
    for (const rule of p.allow ?? []) {
      assert.doesNotMatch(rule, /^(Edit|Write|MultiEdit|NotebookEdit)\b/);
      assert.notEqual(rule, "Bash");
      assert.notEqual(rule, "Bash(*)");
    }
    for (const target of ASK_PATHS) {
      assert.ok(
        (p.ask ?? []).includes(`Edit(${target})`),
        `ask is missing Edit(${target})`,
      );
    }
    for (const target of SECRET_PATTERNS) {
      for (const tool of ["Read", "Edit"]) {
        assert.ok(
          (p.deny ?? []).includes(`${tool}(${target})`),
          `deny is missing ${tool}(${target})`,
        );
      }
    }
    // Edit(path) covers every file-editing tool; these forms never match a call.
    for (const rule of [p.allow, p.ask, p.deny].flatMap((list) => list ?? [])) {
      assert.doesNotMatch(rule, /^(Write|MultiEdit|NotebookEdit)\(/);
    }
    for (const rule of DENY_BASH) {
      assert.ok((p.deny ?? []).includes(rule), `deny is missing ${rule}`);
    }
    for (const command of [
      "gh pr merge 12 --squash",
      "gh pr review 12 --approve",
      "git push --force origin x",
      "git push -f origin x",
    ]) {
      assert.ok(
        !(p.allow ?? []).some((rule) =>
          commandMatches(rule.replace(/^Bash\((.*)\)$/, "$1"), command),
        ),
        `an allow rule matches ${command}`,
      );
    }
  });

  it("AC-8: CI turns the sandbox off for the AI reviewer only", () => {
    const wf = readYaml(".github/workflows/ai-review.yml");
    const step = Object.values(wf.jobs)[0].steps.find((s) =>
      /^anthropics\/claude-code-action@/.test(s.uses ?? ""),
    );
    const args = words(step.with.claude_args);
    const i = args.indexOf("--settings");
    assert.notEqual(i, -1, "claude_args has no --settings");
    assert.deepEqual(JSON.parse(args[i + 1]), { sandbox: { enabled: false } });
    assert.equal(
      settings().sandbox?.enabled,
      true,
      "project settings keep it on",
    );
  });

  it("AC-9: agent worktrees are ignored by git, Prettier and ESLint", () => {
    const lines = (f) =>
      readText(f)
        .split("\n")
        .map((l) => l.trim());
    assert.ok(lines(".gitignore").includes(".claude/worktrees/"));
    assert.ok(lines(".prettierignore").includes(".claude/worktrees/"));
    assert.match(
      readText("eslint.config.mjs"),
      /["']\.claude\/worktrees\/["']/,
    );
  });

  it("AC-10: AGENTS.md documents the guardrails and the sandbox's side effects", () => {
    const md = readText("AGENTS.md");
    const g = section(md, "Guardrails") ?? "";
    for (const want of [
      /sandbox/i,
      /permission rules/i,
      /`agent-scope`/,
      /credential scan/i,
      /secret scanning/i,
      /push protection/i,
      /git switch --no-track -c/,
      /git reset -q/,
      /git restore \./,
      /git commit -F/,
      /never `git commit -a`/i,
      /claude --worktree/,
    ]) {
      assert.match(g, want);
    }
    // Moved to the rule file by context-budget slice 2.
    assert.match(
      readText(".claude/rules/guardrails.md"),
      /sudo apt-get install bubblewrap socat/,
    );
    assert.doesNotMatch(g, /planned/i, "Guardrails still says planned");
    assert.doesNotMatch(md, /Layer 10/, "AGENTS.md still points at Layer 10");
    assert.doesNotMatch(
      section(md, "Subagents") ?? "",
      /No hook enforces them yet/,
    );
    const row = table(section(md, "Limits") ?? "").find((r) =>
      /`agent-scope` hook timeout/.test(r.Limit ?? ""),
    );
    assert.ok(row, "Limits has no agent-scope hook timeout row");
    assert.equal(row.Value, "10 s");
  });
});
