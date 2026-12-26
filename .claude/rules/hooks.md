---
paths:
  - ".claude/hooks/**"
  - ".claude/settings.json"
  - "harness/hooks*.test.js"
---

# Hooks

Detail behind the Hooks section of `AGENTS.md`. Hooks are wired in `.claude/settings.json`. Specs: `docs/specs/hooks.md`, `docs/specs/pre-push-review.md`, `docs/specs/merge-master-before-push.md`.

**Launcher.** Each hook runs through `.claude/hooks/run.sh <hook>`, which finds Node 22+ itself (PATH, nvm and `.nvmrc`, fnm, then fixed folders). If it finds none, the four guards (`secrets-guard`, `merge-guard`, `agent-scope`, `review-gate`) block every tool call they check; the other hooks don't block.

| Hook            | When                                 | What it does                                                                                                                                                                                                             |
| --------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `secrets-guard` | before Read, Edit, Write, Grep, Bash | Denies `.env` and `.env.*` files (not `.env.example`), including quoted, escaped, brace-expanded and dot-glob forms in Bash. Fails closed.                                                                               |
| `agent-scope`   | before Edit, Write, NotebookEdit     | Enforces each project subagent's edit limits from `agent_type` (see `.claude/rules/guardrails.md`). Fails closed.                                                                                                        |
| `merge-guard`   | before Bash                          | Denies merging, auto-merge, adding to the merge queue, approving, pushes to `master`/`main`, force-pushes, the `migration-reviewed` label, `--no-verify` and a GraphQL query read from a file or variable. Fails closed. |
| `after-edit`    | after Edit, Write                    | Formats the file, then typechecks its package (TypeScript) or lints the file (JavaScript); reports `path:line:col CODE message`.                                                                                         |
| `review-gate`   | before Bash                          | Denies `git push` of a branch behind the local `origin/master`, or of a tree with no passing in-session review record. Unlock (human only): `PORTFOLIO_REVIEW_GATE=off`. Fails closed.                                   |
| `review-record` | on SubagentStop (`reviewer`)         | Records a passing reviewer report for the working tree in `.claude/reviews/`. Warns, never blocks.                                                                                                                       |
| `stop-check`    | on Stop                              | With uncommitted changes, runs `npm run check`; on failure blocks the stop once, then allows it with a warning.                                                                                                          |
| `usage-watch`   | each prompt, after every tool        | Near a usage limit, tells the model to hand off, once per session and window. Fails open.                                                                                                                                |

**Status line.** `statusline` is not a hook, but runs through the same launcher. It saves the usage percentages Claude Code gives it to `.claude/usage.json`, which `usage-watch` reads. Spec: `docs/specs/usage-handoff.md`.

**Known gaps.** A command built at run time (`eval`, `$(printf …)`, a script that opens the file) gets past the hooks. `review-gate` never fetches, so a stale local `origin/master` passes; the merge queue is the backstop. The sandbox and permission rules (`.claude/rules/guardrails.md`) are the next layer down. The git pre-commit hook (`.githooks/pre-commit`) still runs the check on every commit, and `commit-msg` checks its subject. `usage-watch` is silent in subagents, in cloud threads, on API-key sessions, before the first response, and with a personal status line that doesn't feed `statusline`.
