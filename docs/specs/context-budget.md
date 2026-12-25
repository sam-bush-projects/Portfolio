---
status: implemented
phase: harness
packages: [root]
---

# A size cap on AGENTS.md

## Problem

Every session and every project subagent loads the root `AGENTS.md` at the start, through `CLAUDE.md`. It is 32,792 bytes and 315 lines, and one slice loads it about five times. Claude Code's docs recommend under 200 lines. All six skills and three of the four agents then point at it as a file to read again. Nothing stops it growing: most ports add lines. ai-bootstrap capped its file in PRs 61, 74 and 86.

## Scope

In:

- A size cap on the root `AGENTS.md`: a Limits row, checked in `npm run check` and lowered slice by slice.
- Skills and agents no longer tell the model to read the root `AGENTS.md`, which it already has.
- Detail that only some tasks need moves to `.claude/rules/*.md`, which Claude Code loads when a session reads a matching file, or to `docs/setup.md` (human steps).

Out:

- When to hand off to a new session: its own port (ai-bootstrap's `session-per-slice`).
- Early auto-compaction: not planned. The owner decided against it for ai-bootstrap on 2026-12-23.
- `frontend/AGENTS.md` and `backend/AGENTS.md`: not planned. They don't load at the start.
- An `ask` permission rule for `.claude/rules/`: not planned. The text has none today, in `AGENTS.md`.

## Behaviour

`checkContextBudget(root)` in `harness/context-budget.js` returns one message per problem. Its test runs it on this repo, so `npm run check` fails on any.

- **Size:** `AGENTS.md` in UTF-8 bytes against the `AGENTS.md size` Limits row.
  - Over: `context-budget: AGENTS.md is <n> bytes, cap <cap> (AGENTS.md Limits)`.
  - No row: `context-budget: AGENTS.md Limits has no "AGENTS.md size" row`.
- **Re-reads:** in `.claude/skills/*/SKILL.md` and `.claude/agents/*.md`, it reports the path and line of a root `AGENTS.md` mention that follows "read" in the same sentence, or sits under `## Read first`, unless `(in context)` comes right after it. `backend/AGENTS.md` and "the package `AGENTS.md` files" are fine.
- **Rule files (slice 2):** each `.claude/rules/*.md` needs a non-empty `paths:` list, every glob matching a tracked file, and a mention in `AGENTS.md`.

The Limits table drops its column padding (`prettier-ignore`, like the spec index), so one long cell no longer adds bytes to every row.

Caps: 30,500 (slice 1), 26,500 (slice 2), 22,000 (slice 3), 18,000 and under 200 lines (slice 4). When the file is full, a new rule replaces or moves another one. Raising the cap is a human decision.

No rule is dropped: each one stays, moves, or is already written where the text points.

## Acceptance criteria

- **AC-1:** Given a temp project whose `AGENTS.md` is one byte over its `AGENTS.md size` row, counting a multi-byte character, when `checkContextBudget()` runs, then it returns only the over-cap message; at exactly the cap it returns nothing; without the row it returns only the missing-row message. On this repo it returns nothing, and the row is at most 30500. Proof: `harness/context-budget.test.js`
- **AC-2:** Given a skill with `` `AGENTS.md` `` under `## Read first`, and an agent step that says to read the spec and `` `AGENTS.md` ``, when it runs, then it returns one message for each, naming path and line. `(in context)` mentions, package files, and mentions that ask for no reading return nothing. Proof: `harness/context-budget.test.js`
- **AC-3:** Given this repo's `AGENTS.md`, when the test reads it, then Status is at most 600 bytes and links to `docs/specs/README.md` and `docs/setup.md`, and no Limits row has padded cells. Proof: `harness/context-budget.test.js`
- **AC-4:** Given `.claude/rules/`, when `checkContextBudget()` runs, then a rule file without `paths:`, with a glob that matches no tracked file, or that `AGENTS.md` never names returns a message for each problem. On this repo, the Hooks and Guardrails sections each name their rule file, and the size row is at most 26500. Proof: `harness/context-budget.test.js`
- **AC-5:** Given `master` after slice 2, when a new session is asked to read `.claude/hooks/merge-guard.cjs`, then the text of `.claude/rules/hooks.md` joins its context without being asked for. A cloud thread counts. Live procedure.
- **AC-6:** Given `AGENTS.md` after slice 3, when the test reads it, then Pull requests names `.claude/rules/pr.md`, Deploy names `.claude/rules/deploy.md` and Connected tools names `docs/setup.md`; Deploy still says that merging deploys and that agents never touch the cluster; and the size row is at most 22000. Proof: `harness/context-budget.test.js`
- **AC-7:** Given `AGENTS.md` after slice 4, when the test reads it, then the size row is at most 18000, the file has fewer than 200 lines, and `checkContextBudget()` returns nothing. Proof: `harness/context-budget.test.js`

## Slices

| #   | ACs              | What ships                                                                                                                                      | Est. core lines |
| --- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the size check in `npm run check`, no re-reads in skills and agents, a short Status and an unpadded Limits table. Cap 30,500. | 390             |
| 2   | AC-4, AC-5       | Hooks and Guardrails detail moves to `.claude/rules/hooks.md` and `guardrails.md`. Cap 26,500.                                                  | 350             |
| 3   | AC-6             | Pull requests, Deploy and Connected tools detail moves to `.claude/rules/pr.md`, `deploy.md` and `docs/setup.md`. Cap 22,000.                   | 350             |
| 4   | AC-7             | Commands, Architecture and the remaining sections get shorter. Cap 18,000 and under 200 lines.                                                  | 300             |

Slices 2 and 3 are mostly moved lines, which count twice. Slice 1 touches many files, each with a one-line change that the re-read check needs to pass.

## Open questions

- What is the end target? Default: ai-bootstrap's, 18,000 bytes and under 200 lines. If slice 4 can't get there without dropping a rule, it stops and asks.
- Older specs (`guardrails` AC-10, `pr-loop` AC-8 and AC-11, `connected-tools` AC-5, `agent-queue` AC-7) say some of the text that moves is in `AGENTS.md`. May slices 2 and 3 change where those criteria and tests look? Default: yes, only the place changes, and each one is listed under the PR's Risks.

## Decisions

- 2026-12-24 (America/Denver): the owner approved the spec and the slice 1 plan, with both open questions at their defaults.
- 2026-12-25 (UTC): the owner approved the slice 3 plan. Three older criteria now look for moved text in its new place, recorded here and not in those specs, because a PR may touch only one spec: `pr-loop` AC-8 (CODEOWNERS and the ruleset file in `.claude/rules/pr.md`, the ruleset command in `docs/setup.md`), `pre-push-review` AC-11 (`gh label create ai-review` in `docs/setup.md`) and `connected-tools` AC-5 (the token command in `docs/setup.md`).
- 2026-12-25 (UTC): the owner approved the slice 4 plan. Limits that share a value or a place share a row, and text that a script's header comment, a skill or a package `AGENTS.md` already gives is cut here.

## Dependencies

- [vertical-slices](vertical-slices.md): `readLimit`.
- [subagents](subagents.md) and [skills](skills.md): the files checked.

## Results

| AC   | Result                                                                                                                                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-5 | ✅ 2026-12-25 UTC, a new Claude Code cloud thread on `master` at b36d809. Reading `.claude/hooks/merge-guard.cjs` with the Read tool added the text of `.claude/rules/hooks.md` to the context. Nothing had asked for that file or opened it before. |
