---
paths:
  - ".claude/settings.json"
  - ".claude/hooks/agent-scope.cjs"
  - ".claude/hooks/lib/scope-paths.cjs"
  - "scripts/refactor-check.mjs"
  - ".github/workflows/ai-review.yml"
  - "scripts/pr-queue.mjs"
  - "harness/{guardrails,credentials,hooks-agent-scope}.test.js"
---

# Guardrails

Detail behind the Guardrails section of `AGENTS.md`. Everything here is in `.claude/settings.json` unless named. Spec: `docs/specs/guardrails.md`.

- **Sandbox.** Claude's shell commands run in a sandbox (bubblewrap on Linux, Seatbelt on macOS). It fails closed: without it, Claude Code won't start in this repo (Anthropic-hosted cloud sessions excepted). On Linux and WSL2 it needs bubblewrap and socat: `sudo apt-get install bubblewrap socat`. To unlock without them, move the settings file as for the hooks (`AGENTS.md`, Hooks); this also turns off the hooks and rules.
- **Hidden credentials.** Sandboxed commands don't see `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_MCP_TOKEN` or `NPM_TOKEN`, and can't read `backend/.env`, `~/.config/gh`, `~/.aws` or `~/.npmrc`. `~/.ssh` stays readable for commit signing.
- **Outside the sandbox** (still under the permission rules and hooks): `docker`, `git push`/`fetch`/`pull`, `npm install`/`ci`, `test:int`, `test:e2e`, `db:test:up`/`down`, `npm start`, `npm run preview`, `npm run pr:queue` and `gh`.
- **Permission rules.** `allow`: the check commands and `git status`/`diff`/`log`/`show`. `ask`: edits to `.claude/` settings, hooks, agents and skills, CI workflows, rulesets, CODEOWNERS, `.githooks/`, `.mcp.json`, `backend/db/` and `.claude/reviews/` (only the `review-record` hook writes review records), and `npm run pr:queue`. `deny`: `.env` files, `gh pr merge`, approving and force-push. Bypass-permissions mode is off.
- **`agent-scope`.** Planner and reviewer edit nothing; test-writer edits only tests and fixtures; implementer edits anything but tests, fixtures and specs; refactorer has the implementer's limits and may not edit a `package.json`, `package-lock.json` or `backend/db/`. Those paths are listed in `.claude/hooks/lib/scope-paths.cjs`, which `npm run refactor:check` also reads.
- **Credential scan.** `harness/credentials.test.js` (part of `npm run check`) fails on token, key and URL-password shapes in any tracked file.
- **CI.** The AI reviewer runs with the sandbox off (`--settings` in `ai-review.yml`), because hosted runners can't start bubblewrap. Its read-only tool list still limits it.

Not covered: a subagent's shell commands can still write any file in the repo; a command run outside the sandbox has the user's full access. `pr:queue` runs repo code outside the sandbox. On the cloud route it misses a push between its last read and the queue call. It can't see a rollback, made on the cluster or by re-running `Images` on an older commit: after one, any merge ships `master` again.
