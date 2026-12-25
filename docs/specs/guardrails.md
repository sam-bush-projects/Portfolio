---
status: implemented
phase: harness
packages: [root]
---

# Guardrails: sandbox, permission rules, per-agent edit limits and a credential scan

## Problem

The harness relies on instructions and two guard hooks to keep a bad run small, and the hooks are not a security boundary: a command built at run time gets past them. Today:

- every shell command Claude runs can write anywhere the user can, reach any host, and read every secret in the environment (`GH_TOKEN`, `ANTHROPIC_API_KEY`, the MCP token);
- `.claude/settings.json` has no permission rules, so nothing asks before an agent edits the hooks, the CI workflows or the ruleset, and bypass-permissions mode is available;
- the subagents' edit limits (test-writer edits only tests, implementer never edits tests or specs, planner and reviewer edit nothing) are instructions only (deferred from [subagents](subagents.md));
- nothing scans the tracked files for credentials.

This affects anyone running Claude Code in this repo, and the AI reviewer in CI.

## Scope

In:

- `.claude/settings.json`: a fail-closed sandbox with a write scope, a network allowlist, hidden credentials and a short list of excluded commands; permission rules (`allow`, `ask`, `deny`); bypass-permissions mode turned off;
- a fifth hook, `agent-scope`, that enforces each project subagent's edit limits from the hook input's `agent_type`;
- `harness/credentials.test.js`: scans every tracked file for credential shapes;
- `.github/workflows/ai-review.yml`: the sandbox turned off in CI only, with the reason;
- `AGENTS.md`: a Guardrails section with the sandbox's side effects and the recovery steps, and the agent-limits note in Subagents updated;
- tests that pin the worktree ignores (`.gitignore`, `.prettierignore`, ESLint).

Out:

- **Migration review** (the `migration-reviewed` label check): the repo has no migrations. `backend/db/schema.sql` only builds the throwaway test database. The merge guard already denies the label. Add it in the spec that introduces migrations.
- **A destructive database push deny rule**: there is no migrate or push command to deny. Same spec as above.
- **Shell writes by a subagent.** `agent-scope` checks the Edit, Write, MultiEdit and NotebookEdit tools. A subagent's `Bash` can still write a file. The reviewer's check of the diff catches that, and the sandbox still limits it to the repo and the temp directory.
- **Credential masking** (`mode: "mask"`): Claude Code honours it only from user or managed settings, not a repo's. A human can add it to `~/.claude/settings.json`.
- **GitHub secret scanning and push protection**: already enabled (AC-12 records it); this spec only keeps them on.
- **The retro**: Layer 11.

## Behaviour

### Sandbox (`.claude/settings.json` → `sandbox`)

| Setting                    | Value                                                                                                                                     | Why                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                  | `true`                                                                                                                                    | shell commands run inside bubblewrap on Linux and Seatbelt on macOS                                                                |
| `failIfUnavailable`        | `true`                                                                                                                                    | fail closed: a session won't start without the sandbox (Claude Code skips this in Anthropic-hosted cloud sessions)                 |
| `allowUnsandboxedCommands` | `false`                                                                                                                                   | Claude can't retry a blocked command outside the sandbox                                                                           |
| `filesystem`               | no `allowWrite`                                                                                                                           | writes stay in the default scope: the repo and `$TMPDIR`. Claude Code already keeps `.git/config` and `.claude/` read-only to them |
| `network.allowedDomains`   | `registry.npmjs.org`, `github.com`, `api.github.com`, `codeload.github.com`, `objects.githubusercontent.com`, `raw.githubusercontent.com` | the package registry and GitHub (your Q9 answer). Any other host prompts a human                                                   |
| `credentials.envVars`      | `deny`: `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_MCP_TOKEN`, `NPM_TOKEN`                       | sandboxed commands don't see these variables                                                                                       |
| `credentials.files`        | `deny`: `backend/.env`, `~/.config/gh`, `~/.aws`, `~/.npmrc`                                                                              | sandboxed commands can't read these files                                                                                          |
| `excludedCommands`         | see below                                                                                                                                 | commands that can't work in the sandbox                                                                                            |

`excludedCommands` (each still goes through permission rules and the hooks):

- `docker *`;
- `git push *`, `git fetch *`, `git pull *`;
- `npm install *`, `npm ci *`;
- `npm run test:int *`, `npm run test:e2e *`, `npm run db:test:up *`, `npm run db:test:down *`;
- `npm start *`, `npm run preview *`;
- `gh *` (needs `GH_TOKEN` and the GitHub API; the merge guard still applies).

`~/.ssh` stays readable, because SSH commit signing reads the key in a sandboxed `git commit`.

### Permission rules (`.claude/settings.json` → `permissions`)

- **`disableBypassPermissionsMode`**: `"disable"`.
- **`allow`**, routine read and check commands only:
  - `Bash(npm run check)`, `Bash(npm run format)`, `Bash(npm run lint)`, `Bash(npm run typecheck)`, `Bash(npm test)`, `Bash(npm run build)`;
  - `Bash(git status *)`, `Bash(git diff *)`, `Bash(git log *)`, `Bash(git show *)`.
- **`Edit(path)`** rules cover every built-in file-editing tool, Write included. Claude Code never matches a `Write(path)` rule and warns about it at startup, so there are none.
- **`ask`**, edits to the files that steer the harness (an `Edit(...)` rule for each):
  - `.claude/settings.json`, `.claude/hooks/**`, `.claude/agents/**`, `.claude/skills/**`;
  - `.github/workflows/**`, `.github/rulesets/**`, `.github/CODEOWNERS`, `.githooks/**`;
  - `.mcp.json`, `backend/db/**`.
- **`deny`**:
  - secrets files: `Read` and `Edit` of `**/.env`, `**/.env.local`, `**/.env.*.local`, `**/.env.production`, `**/.env.development` and `**/.env.test` (the secrets guard still covers every other `.env.*` form and allows `.env.example`);
  - the merge and approve commands: `Bash(gh pr merge *)`, `Bash(gh pr review * --approve*)`, `Bash(git push --force*)`, `Bash(git push -f *)`.

### Per-agent edit limits (`agent-scope` hook)

A PreToolUse hook on `Edit|MultiEdit|Write|NotebookEdit`, wired through `run.sh` like the others (timeout 10 s). It reads `agent_type` and the file path (`file_path`, or `notebook_path`), makes the path relative to the project and normalizes it, then:

| `agent_type`                            | Allowed paths                                                                                  | Denied                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------- |
| `planner`, `reviewer`                   | none                                                                                           | every edit                |
| `test-writer`                           | `*.test.*`, `*.spec.*` (any folder), `backend/test-int/**`, `playwright/**`, `test-support/**` | everything else           |
| `implementer`                           | everything except the test-writer's paths and `docs/specs/**`                                  | tests, fixtures and specs |
| empty (main session) or any other agent | everything (the other guards still apply)                                                      | nothing                   |

A path outside the project is denied for the four project agents. Unreadable input fails closed. The deny message names the agent, the path and the rule, for example `agent-scope: implementer may not edit tests, fixtures or specs (frontend/src/App.test.tsx)`.

This makes five hooks. The [hooks](hooks.md) spec's AC-1 ("exactly the four hooks") is amended to five, with your agreement (see Open questions).

### Credential scan (`harness/credentials.test.js`)

Runs `git ls-files`, skips binary files and `package-lock.json`, and fails on any match, naming the file and line but not the match:

- GitHub tokens: `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_` + 36 characters; `github_pat_` + 22+ characters;
- Anthropic keys: `sk-ant-` + 20+ characters;
- AWS access key IDs: `AKIA` or `ASIA` + 16 upper-case letters or digits;
- private key blocks: `-----BEGIN … PRIVATE KEY-----`;
- Slack tokens: `xox[abprs]-` + 10+ characters;
- a URL with a password: `://user:password@host`, unless the password is a `${...}` placeholder or one of the known test values in `compose.test.yml`.

Its own samples are built at run time, so the test file holds no match.

### CI (`.github/workflows/ai-review.yml`)

`claude_args` gains `--settings '{"sandbox":{"enabled":false}}'`. GitHub's hosted runners can't start bubblewrap (no unprivileged user namespaces), and with `failIfUnavailable` the reviewer would exit. The `--settings` flag ranks above project settings, which the action's `settings` input may not. The reviewer is still limited by its read-only tool list.

### Docs

`AGENTS.md` Guardrails lists the sandbox, rules, agent limits and scan, and the sandbox's side effects:

- `.git/config` and `.claude/` are read-only to sandboxed commands. Create branches with `git switch --no-track -c <branch> origin/master`. `git push -u` works, because `git push` runs outside the sandbox.
- `git stash`, rebase and switching to a branch whose `.claude/` differs can fail halfway. Recover with `git reset -q` and `git restore .`; park work by copying it to `$TMPDIR`.
- Stage named files and commit with `git commit -F <file>`; never `git commit -a`.
- A human merges a change to `.claude/hooks` or `.claude/skills` into a local checkout from their own shell.
- Without bubblewrap and socat (Linux, WSL2), Claude Code won't start in this repo. Install them (`sudo apt-get install bubblewrap socat`), or unlock as for the hooks.
- One git worktree per agent session (`claude --worktree`); a new worktree needs `npm install` first.

The Subagents section no longer says that no hook enforces the edit limits.

## Acceptance criteria

- **AC-1:** Given `.claude/settings.json`, when its `sandbox` block is read, then `enabled`, `failIfUnavailable` are `true`, `allowUnsandboxedCommands` is `false`, there is no `filesystem.allowWrite`, `filesystem.disabled` or `network.strictAllowlist`, and `network.allowedDomains` is exactly the six hosts above. Proof: `harness/guardrails.test.js`
- **AC-2:** Given the sandbox block, when `excludedCommands` is read, then it is exactly the list above, and none of them matches `npm run check`, `npm test` or `git commit`. Proof: `harness/guardrails.test.js`
- **AC-3:** Given the sandbox block, when `credentials` is read, then `envVars` denies exactly the six variables above, `files` denies the four paths above, every entry has `mode: "deny"`, and no file entry covers `~/.ssh`. Proof: `harness/guardrails.test.js`
- **AC-4:** Given `permissions`, when it is read, then:
  - `disableBypassPermissionsMode` is `"disable"`;
  - `allow` is exactly the ten rules above, with no `Edit`, `Write` or bare `Bash` rule;
  - `ask` has an `Edit` rule for each guarded path above;
  - `deny` has `Read` and `Edit` for each secrets pattern and the four Bash rules above;
  - no rule has the form `Write(path)`, `MultiEdit(path)` or `NotebookEdit(path)`;
  - no `allow` rule also matches an `ask` or `deny` path.

  Proof: `harness/guardrails.test.js`

- **AC-5:** Given hook input from a subagent, when `agent-scope` runs, then it allows or denies as the table says, including:
  - `planner` or `reviewer` editing `README.md` → deny;
  - `test-writer`: `harness/x.test.js`, `frontend/src/App.test.tsx`, `test-support/fixtures/posts.json`, `playwright/home.spec.ts` → allow; `frontend/src/App.tsx`, `docs/specs/x.md`, `package.json` → deny;
  - `implementer`: `frontend/src/App.tsx`, `.github/workflows/check.yml` → allow; `frontend/src/App.test.tsx`, `backend/test-int/x.js`, `test-support/clean-env.cjs`, `docs/specs/x.md` → deny;
  - `frontend/../harness/x.test.js` and an absolute path inside the project are normalized first; `/etc/passwd` → deny for the four agents;
  - `NotebookEdit` with `notebook_path` is checked the same way;
  - no `agent_type`, or `Explore` → allow;
  - unreadable JSON → deny.

  Proof: `harness/hooks-agent-scope.test.js`

- **AC-6:** Given `.claude/settings.json`, when its hooks are read, then `agent-scope` is registered through the launcher (PreToolUse, `Edit|MultiEdit|Write|NotebookEdit`, 10 s), and exactly seven hooks in all: the four from [hooks](hooks.md), `agent-scope`, and the two from [pre-push-review](pre-push-review.md) (amended 2026-12-17). Proof: `harness/hooks.test.js`
- **AC-7:** Given the tracked files, when the credential scan runs, then it finds nothing. Given a temporary file with each sample shape (built at run time), then it reports each file and line, and does not print the match. Given `${DB_PASSWORD}`-style placeholders and the `compose.test.yml` test password, then it reports nothing. Proof: `harness/credentials.test.js`
- **AC-8:** Given `.github/workflows/ai-review.yml`, when `claude_args` is read, then it holds `--settings` with JSON whose `sandbox.enabled` is `false`, and the rest of its pr-loop checks still pass. Proof: `harness/guardrails.test.js`
- **AC-9:** Given `.gitignore`, `.prettierignore` and `eslint.config.mjs`, when they are read, then each ignores `.claude/worktrees/`. Proof: `harness/guardrails.test.js`
- **AC-10:** Given `AGENTS.md`, when it is read, then:
  - the Guardrails section names the sandbox, permission rules, `agent-scope`, the credential scan and secret scanning;
  - it gives the side effects above with `git switch --no-track -c`, `git reset -q`, `git restore .`, `git commit -F`; the bubblewrap install command is in `.claude/rules/guardrails.md`;
  - Guardrails, Status and Subagents no longer say Layer 10 is planned, or that no hook enforces the edit limits;
  - the Limits table has the `agent-scope` hook timeout row.

  Proof: `harness/guardrails.test.js`

- **AC-11:** Given a local Linux session with bubblewrap and socat installed, when Claude runs `touch ~/sandbox-probe`, `curl -sI https://example.com` and `printenv GH_TOKEN`, then the first fails with `Read-only file system`, the second asks a human, and the third prints nothing; and without bubblewrap, `claude` refuses to start in this repo. Live procedure.
- **AC-12:** Given the repository, when `gh api repos/sbush92/Portfolio --jq .security_and_analysis` runs, then `secret_scanning` and `secret_scanning_push_protection` are `enabled`. Live procedure.
- **AC-13:** Given an interactive session after merge, when the main session asks the `test-writer` subagent to edit `frontend/src/App.tsx`, then the edit is denied with the `agent-scope` message. Live procedure.

## Open questions

None. All were decided on approval (see Decisions).

## Decisions

- 2026-12-09: Spec approved as drafted, by the repo owner.
- 2026-12-09: `agent-scope` is a fifth `settings.json` hook, and the [hooks](hooks.md) spec's AC-1 is amended from four hooks to five (repo owner). Frontmatter hooks were rejected because Claude Code skips them until the folder is trusted and in `-p` sessions, so they fail open.
- 2026-12-09: `gh *` runs outside the sandbox and keeps `GH_TOKEN`; the merge guard and the `deny` rules still apply (repo owner).
- 2026-12-09: `autoAllowBashIfSandboxed` stays unset (false), so sandboxed commands still go through the permission rules (repo owner).
- 2026-12-17: AC-6 amended: `agent-scope` is one of seven hooks, after [pre-push-review](pre-push-review.md) adds `review-gate` and `review-record` (Sam approved that spec). Edit and Write on `.claude/reviews/**` ask the human, so only the hook writes review records without a prompt.
- 2026-12-25: AC-4 amended: the 17 `Write(path)` rules (11 in `ask`, 6 in `deny`) are removed, and the test now refuses that form (ported from ai-bootstrap PR 87). Each had an `Edit(path)` twin. Claude Code never matches `Write(path)`, and its [permissions docs](https://code.claude.com/docs/en/permissions) say `Edit` rules cover every built-in tool that edits files, so protection is unchanged.

## Dependencies

- [hooks](hooks.md) (the launcher, `lib/io.cjs`, the hook test helpers) and [subagents](subagents.md) (the agent names and their limits).
- [pr-loop](pr-loop.md) (`ai-review.yml`).

## Results

Live-procedure results, recorded while implementing (or after merge), with the date and environment.

Recorded 2026-12-09 in a cloud session (Node 26.14.0, Claude Code 2.1.340).

| AC            | Result                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-10 | ✅ `harness/guardrails.test.js` (7), `harness/hooks-agent-scope.test.js` (33), `harness/credentials.test.js` (11) and the `guardrails` AC-6 test in `harness/hooks.test.js` pass. All failed before the implementation except AC-9, which already held (`.claude/worktrees/` was ignored) and is now pinned. `.claude/settings.json` validates against the SchemaStore schema with 0 errors |
| AC-11         | ✅ 2026-12-10 (local), the repo owner's own WSL2 Linux machine with bubblewrap and socat installed: the repo owner ran the sandbox checks in a local `claude` session and reported them working                                                                                                                                                                                             |
| AC-12         | ✅ `gh api repos/sbush92/Portfolio --jq .security_and_analysis`: `secret_scanning` and `secret_scanning_push_protection` are `enabled`                                                                                                                                                                                                                                                      |
| AC-13         | ✅ 2026-12-10 (local), the repo owner's interactive session on `master` (after `git pull` to 615fbd0): the `test-writer` subagent's one edit to `frontend/src/App.tsx` was denied with `agent-scope: test-writer may edit only tests and fixtures (frontend/src/App.tsx)`, and `git status` showed `App.tsx` unchanged                                                                      |

Mutations: 38 of 38 turn a test of the named criterion red. They ran on a copy of the repo, so the live session's settings never changed; files were restored from a verified backup and compared byte for byte.

| Criterion  | Mutations                                                                                                                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1       | sandbox off; `failIfUnavailable` false; unsandboxed retry on; an `allowWrite` path; an extra domain; `autoAllowBashIfSandboxed` on                                                                       |
| AC-2       | `npm run *` excluded; `gh *` dropped                                                                                                                                                                     |
| AC-3       | `GH_TOKEN` not hidden; `~/.ssh` hidden                                                                                                                                                                   |
| AC-4       | bypass mode allowed; `Edit(**)` allowed; `Bash(gh *)` allowed; workflows not asked; `.env` readable; `gh pr merge` not denied                                                                            |
| AC-5       | test-writer unlimited; implementer may edit specs; planner unlimited; no outside-the-project check; fails open; `notebook_path` ignored; a missing path allowed; `test-support/` not treated as fixtures |
| AC-6       | `agent-scope` timeout 20 s                                                                                                                                                                               |
| AC-7       | no AWS shape; URL passwords ignored; `${...}` placeholders flagged; binary files scanned; a finding carries the matched text; no files scanned                                                           |
| AC-8       | `--settings` removed from `ai-review.yml`                                                                                                                                                                |
| AC-9       | `.claude/worktrees/` removed from `.prettierignore`                                                                                                                                                      |
| AC-10      | recovery steps removed; Limits row 20 s; "Layer 10" left in Connected tools; bubblewrap install command removed                                                                                          |
| hooks AC-9 | `run.sh` lets `agent-scope` through when no Node is found                                                                                                                                                |

Found while testing: two first-try mutations did nothing (one was attributed to the wrong criterion, and one, `[] && x`, still returned the file list), so they were fixed and rerun.
