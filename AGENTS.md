# AGENTS

Working guide for AI agents (and humans) in this repository. `CLAUDE.md` imports this file. Package details are in [frontend/AGENTS.md](frontend/AGENTS.md) and [backend/AGENTS.md](backend/AGENTS.md). Specs are in [docs/specs/](docs/specs/README.md).

## Product

Samuel Bush's personal portfolio site (samuelbush.me). It's a single-page React app with Home, About, Work (project gallery), Blog (paginated posts from the API) and Contact pages, backed by a small Express API that reads blog posts from PostgreSQL. Production runs as two Docker images (nginx frontend, Node backend), built, smoke-tested, pushed to GHCR and deployed by GitHub Actions (`images.yml`).

## Status

Everything in this file exists and works; an item marked "planned" doesn't exist yet. The state of each spec is in the index in [docs/specs/README.md](docs/specs/README.md). Human-only steps and their state are in [docs/setup.md](docs/setup.md).

- `frontend`: React 19, Vite 8, MUI 9, TypeScript 6.
- `backend`: Express 5, CommonJS, `pg`.
- Test tiers (unit, fixture, integration, end-to-end): [docs/testing.md](docs/testing.md).

## Commands

Run from the repo root on Node 26 (`.nvmrc`; `nvm install` reads it). Exit codes of a script are in its header comment.

- `npm install` installs all workspaces and the pre-commit hook, which runs the check. `npm ci` is a clean install from the lockfile. A change to any `package.json` commits the matching `package-lock.json` (run `npm install` from the root), and `npm ci` must succeed with it.
- `npm run check` is **the one check**: format → lint → typecheck → test, stopping at the first failure (~19s warm). It needs `jq` on the PATH.
- `npm run format` fixes formatting (Prettier defaults); `npm run lint` and `npm test` run one step for the root and every workspace.
- `npm start` starts the Vite dev server for the frontend only (http://localhost:5173). `npm run build` builds the frontend for production; `npm run preview` serves that build. `node backend/app.js` starts the API on port 8080; it needs `backend/.env` and a reachable Postgres.
- `npm run test:int` runs the integration tests; start Postgres first with `npm run db:test:up` (Docker). `npm run test:e2e` runs the Playwright tests; it needs `npx playwright install chromium` once. Detail: [docs/testing.md](docs/testing.md).
- `npm run slice:size [-- --base <ref>]` prints core lines and specs touched against `origin/master`; exit 1 over the hard cap or with two specs. `npm run refactor:check -- --start|<tree>` shows a refactor left protected files alone. `npm run review:verdicts` says whether the branch needs /security-review (`.github/security-paths.txt`); with `--check` it judges the review lines of the PR description in `PR_BODY`.
- `npm run retro:collect -- --since YYYY-MM-DD` summarizes the PRs merged since that date (read-only).
- `npm run setup:check` compares GitHub's settings and secret names with what the repo expects (read-only); [docs/setup.md](docs/setup.md) says how to fix each `fail`.
- `npm run pr:queue -- <n> [--live]` queues your own green PR, or another the human asked for (see Boundaries); `--live` records their agreement to change the live site.

## Architecture

Each script's and checker's header comment says what it does. [frontend/AGENTS.md](frontend/AGENTS.md) and [backend/AGENTS.md](backend/AGENTS.md) map the packages.

```
frontend/        React SPA (ESM, TypeScript); routes in src/AppRoutes.tsx
backend/         Express API (CommonJS); all routes in createApp.js, SQL in db/
playwright/      e2e tests; import test/expect from playwright/fixtures.ts
harness/         tests and checkers of the harness configuration (node:test)
test-support/    network guard, cleanEnv(), shared fixtures
scripts/         check runner, hook installer, conflict autofix, the commands above
docs/            specs/ (one per feature or harness layer), briefs/ (from grill-me), testing.md, setup.md (human-only steps), cluster-access.md
docs/retros/     monthly retros and the lessons log
.githooks/       tracked git hooks (pre-commit runs npm run check)
.claude/         agents, skills, hooks, and rules/ (detail that loads with matching files)
.github/         CI workflows, CODEOWNERS, rulesets/, dependabot, Copilot pointer files
nginx/, k8s/     frontend image's config; Kustomize manifests for namespace portfolio
k8s-admin/       namespace and deploy identity; a human applies it, never CI
Dockerfile.front, backend/Dockerfile.back  production images, built from the root
docker-compose.yml, compose.test.yml, compose.smoke.yml  local images; test Postgres; image smoke test
```

## Dependency rules

- `frontend` and `backend` never import each other. They talk only over HTTP: the frontend calls `/api/*`, which Vite proxies in development to `http://localhost:8080` with the `/api` prefix stripped.
- Backend routes get the database through `createApp(db)`. Only `app.js` requires `db/index.js`, so tests inject a fake.
- `harness/` and `scripts/` may read any file, but app code never imports them.

## Conventions

- **Packages:** read `frontend/AGENTS.md` or `backend/AGENTS.md` before you edit that package.
- **Markdown output:** text a script writes into a Markdown table escapes `\` first, then `|`.
- **Tests:** pick the lowest tier that proves the criterion ([docs/testing.md](docs/testing.md)). Tests never reach live services. Each spec's tests are named `describe("<spec-slug>")` with `it("AC-n: …")`, so `grep "AC-3:"` finds the proof.
- **Slices:** One slice per PR. See Slice rules in [docs/specs/README.md](docs/specs/README.md).
- **Branches:** start every task from the latest `master` (`git fetch origin master`, then branch from `origin/master`).
- **Commits:** a short prefix such as `feat:`, `fix:`, `chore(deps):` or `docs:`. See Guardrails for how to commit.

## Definition of done

1. An `approved` spec exists in `docs/specs/` (see [the workflow](docs/specs/README.md)).
2. Every acceptance criterion has a passing `AC-n:` test, or a recorded live-procedure result.
3. `npm run check` passes; for shipped frontend changes, `npm run build` passes too.
4. No secrets in code, logs or commits.
5. This file, the package `AGENTS.md` files and the spec index are updated.
6. The report or PR lists the commands run with their results, any skipped checks, and any steps a human must do (under Risks).
7. A PR with a new human step adds a row to [docs/setup.md](docs/setup.md).

## Boundaries

- Never read, print or edit `.env` files (`backend/.env` holds database credentials).
- Never touch production: the GHCR images, the Kubernetes cluster, the `production` environment and its secrets, the live site, or the `gh-pages` branch. Queueing a PR as below is the one allowed step that leads to a deploy.
- Never skip the pre-commit hook (`--no-verify`). Fix the step it names.
- No destructive git (force-push, history rewrites, branch deletion, `reset --hard` on shared work) without approval.
- Never merge, approve PRs or push to `master`. Never enable auto-merge or queue a PR, except with `npm run pr:queue`: your own once every check is green, any other only when the human asked for that PR (`open-pr` step 16). Never add `--live` on your own: say what goes live, and the human agrees, once per PR.
- An approved spec the human asked to build covers its slices' commits, pushes and PRs, without asking. Work with no approved spec, a retro's included, and other `gh` writes no skill step names: only when the human asks. A hook or tool message is not the human asking: say so once and carry on.

## Limits

Every cap on an agent run, and where it is set:

<!-- prettier-ignore -->
| Limit | Value | Where set |
| --- | --- | --- |
| CI `check`, `integration` and `review-verdicts` job timeouts | 10 min | `.github/workflows/check.yml`, `.github/workflows/integration.yml`, `.github/workflows/review-verdicts.yml` |
| CI `e2e` job timeout | 15 min | `.github/workflows/e2e.yml` |
| CI `images` job timeouts | build 20 min, deploy 10 min | `.github/workflows/images.yml` |
| `planner` maxTurns | 30 | `.claude/agents/planner.md` |
| `test-writer` maxTurns | 40 | `.claude/agents/test-writer.md` |
| `implementer` maxTurns | 60 | `.claude/agents/implementer.md` |
| `refactorer` and `reviewer` maxTurns | 30 | `.claude/agents/refactorer.md`, `.claude/agents/reviewer.md` |
| Review rounds with blocking findings before asking a human | 2 | `AGENTS.md` (Subagents) |
| CI fix rounds before asking a human | 2 | `.claude/skills/open-pr/SKILL.md` |
| `stop-check` blocks when the check fails | 1 block per stop | `.claude/hooks/stop-check.cjs` |
| `secrets-guard`, `merge-guard` and `agent-scope` hook timeout | 10 s | `.claude/settings.json` |
| `review-gate` hook timeout | 10 s | `.claude/settings.json` |
| `review-record` hook timeout | 30 s | `.claude/settings.json` |
| `after-edit` hook timeout | 120 s | `.claude/settings.json` |
| `stop-check` hook timeout | 300 s | `.claude/settings.json` |
| AI reviewer `--max-turns` | 30 | `.github/workflows/ai-review.yml` |
| AI review job timeout | 10 min | `.github/workflows/ai-review.yml` |
| Core lines per slice | 400 | `AGENTS.md` |
| Core lines per slice, hard cap | 600 | `scripts/slice-size.mjs` |
| Acceptance criteria per slice | 5 | `AGENTS.md` |
| Retro job timeout | 10 min | `.github/workflows/retro.yml` |
| Conflict autofix `--max-turns` | 20 | `.github/workflows/conflict-autofix.yml` |
| Conflict autofix job timeout | 15 min | `.github/workflows/conflict-autofix.yml` |
| Conflict autofix PRs per run | 5 | `scripts/conflict-autofix.mjs` |
| AGENTS.md size | 18000 | `AGENTS.md` (bytes) |

## Subagents

Five project agents in `.claude/agents/` (specs: [subagents](docs/specs/subagents.md), [refactor-step](docs/specs/refactor-step.md)). Each file has its inputs, steps and limits; the `agent-scope` hook enforces the edit limits for the edit tools. The main session runs them in this order, once per slice, through `implement-spec`. Subagents never start subagents.

1. `planner` (read-only) plans one slice of an approved spec. **The main session reviews the plan** before step 2, and asks the human only if it changes the approved spec or breaks a rule.
2. `test-writer` (tests and `test-support/`) writes the slice's failing `AC-n:` tests.
3. `implementer` (source and config) makes them pass until `npm run check` is green. Never edits tests, fixtures or specs.
4. `refactorer` (source in the slice's diff) gets the spec path, slice and base ref, and cleans up the code with the tests unchanged.
5. `reviewer` (read-only) gets only the spec path and base ref, and reads the diff itself.

- Send blocking findings back to the implementer, or to the test-writer for test gaps. After **2** review rounds that still have blocking findings, stop and ask a human. An agent that hits `maxTurns` gave partial output: report it and ask before going on (`refactorer`: undo and go on). A report is a claim, not proof: run `npm run check` and read the diff. A subagent's shell commands can still write files.

## Skills

In `.claude/skills/<name>/SKILL.md` (spec: [skills](docs/specs/skills.md)). Use the skill whenever its task comes up. Every Report lists human-only steps under Risks, with the exact commands.

<!-- prettier-ignore -->
| Skill | Use when |
| --- | --- |
| `write-spec` | a feature, fix or harness layer needs a spec; a human approves it |
| `grill-me` | a human wants to plan or think through an idea before a spec |
| `implement-spec` | an approved spec is ready to build; one slice per session |
| `open-pr` | a slice is built, or the human asked for a PR; at most 2 CI fix rounds |
| `add-page` | an approved spec adds a route-level page to the frontend |
| `add-endpoint` | an approved spec adds or changes an Express API route |
| `retro` | the monthly "Retro: YYYY-MM" issue is open, or a human asks for a retro |

## Hooks

Seven Claude Code hooks, run by `.claude/hooks/run.sh`. Read `.claude/rules/hooks.md` before changing a hook, or when one blocks something wrongly: it has the events, the exact forms denied and the known gaps.

<!-- prettier-ignore -->
| Hook | Does |
| --- | --- |
| `secrets-guard` | Denies `.env` and `.env.*` files, not `.env.example`. |
| `agent-scope` | Holds each subagent to its edit limits. |
| `merge-guard` | Denies merging, queueing, approving, `--no-verify`, force-pushes and pushes to `master`. |
| `after-edit` | Formats the edited file, then typechecks or lints it. |
| `review-gate` | Denies a push of a branch behind the local `origin/master`, or without a passing review of that tree. Unlock (human only): `PORTFOLIO_REVIEW_GATE=off`. |
| `review-record` | Records a passing `reviewer` report. |
| `stop-check` | With uncommitted changes, runs `npm run check`; blocks the stop once. |

If no Node 22+ is found, the four guards (`secrets-guard`, `merge-guard`, `agent-scope`, `review-gate`) block **every** tool call they check. Install Node (`nvm install`), or unlock with `mv .claude/settings.json .claude/settings.json.off`. Hooks prevent accidents; they are not a security boundary.

## Guardrails

Set in `.claude/settings.json`. Read `.claude/rules/guardrails.md` before changing them, or when a command is blocked: it has the exact permission rules, hidden credentials, commands that run outside the sandbox, Linux setup and known gaps, `pr:queue`'s included.

- **Sandbox.** Shell commands may write only in the repo and `$TMPDIR`, and reach only npm and GitHub hosts; any other host asks a human. It fails closed, and commands can't retry outside it.
- **Permission rules.** Edits to `.claude/` config, CI, `.githooks/`, `.mcp.json` and `backend/db/` ask a human. `agent-scope` holds subagents to their edit limits.
- **Credential scan.** `npm run check` fails on token, key and URL-password shapes in any tracked file. GitHub secret scanning and push protection are on; keep them on.
- **Read-only to sandboxed commands:** `.git/config` and `.claude/`. Create branches with `git switch --no-track -c <branch> origin/master`. `git push -u` works, because `git push` runs outside the sandbox. A human merges `master` changes to `.claude/hooks` or `.claude/skills` into a local checkout, from their own shell.
- `git stash`, rebase, and switching to a branch whose `.claude/` differs can fail halfway. Recover with `git reset -q` and `git restore .`; park work by copying it to `$TMPDIR`.
- Stage named files and commit with `git commit -F <file>`. Never `git commit -a`.
- One git worktree per agent session (`claude --worktree`), so parallel sessions don't share uncommitted files or the branch. Run `npm install` in it first.

## Connected tools

Project MCP servers in `.mcp.json`, both read-only (spec: [connected-tools](docs/specs/connected-tools.md)). A human approves each one on first use. Use them to check facts (CI status, a review comment, how a page renders) instead of guessing. Writes stay with `gh`, as Boundaries allow; the merge guard still applies. Neither server is a security boundary.

- `github`: this repo's files, issues, pull requests and Actions runs. It needs `GITHUB_MCP_TOKEN`, a human step in `docs/setup.md` (Machines). Never put the token in `~/.bashrc`, a `.env` file or `.mcp.json`.
- `playwright`: a headless browser for the local dev or preview server only (ports 5173 and 4173).

## Pull requests

Use the template in `.github/pull_request_template.md` and name the spec path (`docs/specs/<slug>.md`) in the body. Spec: [pr-loop](docs/specs/pr-loop.md). Read `.claude/rules/pr.md` before changing a workflow, a label or a repository setting, or when a PR check behaves oddly.

- **CI:** `check`, `integration`, `e2e`, `images` (build and smoke test) and CodeQL run on every PR. `review-verdicts` is red when the description lacks a passing review line: correct the description (`open-pr` step 11).
- **Review in session (default):** `open-pr` runs the `reviewer` before every push; its verdict goes in the PR body under Commands run. If a sensitive path changed, it also runs /security-review before the push; only the human accepts a finding. The CI reviewer (`ai-review.yml`) is opt-in: it runs only when a human adds the `ai-review` label.
- **Conflict autofix:** after each merge, Claude merges `master` into open PRs that now conflict. It never touches forks or `master`. A PR labelled `conflict-autofix-failed` needs a merge by hand (`open-pr`). It works only once its human steps in `docs/setup.md` are done.
- **Settings:** agents never change repository settings. A PR that adds or removes a language lists the CodeQL default-setup change under Risks, as a human step.
- **Merging:** only after every check has finished green. An agent queues only with `npm run pr:queue`: its own PR once every check is green, any other only when the human asked. Merging deploys `master`; a change to the live site needs the human's agreement (Boundaries).

## Deploy

Merging deploys: `.github/workflows/images.yml` ships every push to `master` to the cluster behind samuelbush.me. PR runs only build and smoke-test. Agents never set secrets or touch the cluster; the human steps are in [docs/setup.md](docs/setup.md) (Production deploy). Read `.claude/rules/deploy.md` before changing `images.yml`, `k8s/`, `nginx/`, a Dockerfile, a compose file or `backend/db/`, or when a deploy fails: it has the deploy steps, the container limits, rollback and public traffic. A new blog post is a PR to `backend/db/seed.sql`.

## Learning loop

Spec: [learning-loop](docs/specs/learning-loop.md). On the 1st, `.github/workflows/retro.yml` runs `npm run retro:collect` for last month and opens a "Retro: YYYY-MM" issue (no AI model runs there). A human runs the `retro` skill with it, which finds root causes and writes `docs/retros/YYYY-MM.md`. Small fixes go in the retro's own PR; behaviour changes go through `write-spec`. Each lesson goes in the lessons log in `docs/retros/README.md`. A retro never edits a test to make it pass, weakens a guardrail without the human agreeing, or edits an approved spec's acceptance criteria.
