---
spec: docs/specs/session-per-slice.md
---

# session-per-slice: handoff

## Plan

Reviewed 2026-12-26 by the main session.

All tests are unit tests in `harness/session-per-slice.test.js`, `describe("session-per-slice")`.

### Slice 1 (AC-1 to AC-3)

1. Tests: AC-1 (repo passes, each broken handoff, no folder, template skipped), AC-2 (planner Inputs, `implement-spec`), AC-3 (Sessions, Architecture, budget). Demo handoffs in the tests have valid, matching Slices tables, so slice 2's rules add no second message.
2. `harness/handoffs.js`: `checkHandoffs(root)` with `frontmatter` and `section` from `harness/helpers.js`. Missing or invalid frontmatter gives one message and skips the rest of that file.
3. `.claude/agents/planner.md` and `.claude/skills/implement-spec/SKILL.md`. Keep the 14 step numbers: other steps and tests refer to them.
4. `AGENTS.md`: Sessions after Subagents, `handoffs/` in Architecture. Room comes from Guardrails (worktree rule moves), Subagents, Skills, merged Limits rows with the same value, and Learning loop's last sentence (the `retro` skill has it).

### Slice 2 (AC-4, AC-5; AC-6 after merge)

1. Tests: AC-4 (valid table; a spec with no table skips the numbers; each broken table gives one message), AC-5 (`open-pr` order, stop, Never; who goes on).
2. `harness/handoffs.js`: use `table` from helpers. Compare sorted `#` values with the spec's table; `else if` between the state and branch rules, so each fault gives one message; skip row rules when the section is missing.
3. `.claude/skills/open-pr/SKILL.md`. Never renumber: tests pin steps 6, 7, 8, 11, 12, 13, 14 and 16.
   - Step 3, at the start: set the slice's row and `Next session`. Don't write `git commit` there (`slice-size` AC-8).
   - Step 11 opens with: read the CI state once, report it with the PR link and start line, then stop. Add the cloud thread and local session bullets. Keep the fix procedure, "at most **2** CI fix rounds" and the `review-verdicts` bullets.
   - Steps 12 and 15: a later event or session marks the PR ready and queues it. Description, Never and Report follow.
4. `implement-spec` step 14: end once `open-pr` has reported the PR link and CI state.
5. `AGENTS.md` Sessions: two lines, no CI polling and who goes on. To make room, cut text the skills or `.claude/rules/pr.md` carry in Pull requests, and join the `setup:check` and `retro:collect` bullets.
6. Index row: `approved (AC-6 pending after merge)`. `docs/template-sync.md`: row 55. No `docs/setup.md` row: it doesn't list live procedures.

Answers:

- May a new session that fixes a red check queue the PR? As `open-pr` step 16 says today ("opened or fixed"), because the spec doesn't change who may queue. A session that only queues needs the human's ask.

Risk, gone since the port of the template's PR 138: `port-template` step 7 committed the PR number after the PR opened. The next port fills it in now.

## Slices

| #   | State  | Branch                       | PR   |
| --- | ------ | ---------------------------- | ---- |
| 1   | merged | claude/project-thread-ytrr8b | #284 |
| 2   | merged | claude/project-thread-od00yy | #291 |

## Next session

No slice is left to build. AC-6 is a live procedure: it runs with the next spec that has two or more open slices, after slice 2 merges.

Start line, once that spec's first two slices are built: `Record the AC-6 result of docs/specs/session-per-slice.md`, in a new session from the latest `main`.

Now: branch: a new one from origin/main, uncommitted none, last `npm run check` passed, next action: check whether `usage-handoff` slices 2 to 5 (#326, #327, #328, #330) prove AC-6, and record the result. Open follow-ups: the dead guard step in `pr-conflicts.yml`, and one helper for the spec file list (see Lessons).

Read: AC-6 and Results in the spec, and the handoff of the spec that was built. It is deleted, so read it with `git show c620030:docs/handoffs/usage-handoff.md`.

Lessons:

- `AGENTS.md` has 199 lines (the limit is under 200): join or cut lines before adding one.
- In `implement-spec`, `vertical-slices` AC-12 checks the first step that says `reviewer`, so earlier steps say "the review".
- `skills` AC-3 treats a backticked path in a skill as a repo file, so write origin/main without backticks in new text.
- Harness tests pin the numbers of `open-pr` steps 6, 7, 8, 11, 12, 13, 14 and 16. Add text to a step instead of adding a step.
- Follow-up, not part of this spec: the step in `.github/workflows/pr-conflicts.yml` that looks for `--all` in main's script does nothing since `cross-pr-conflicts` slice 2 merged. `harness/pr-conflicts-docs.test.js` (AC-5) tests it, so they change together.
- Follow-up, not part of this spec: `harness/spec-evidence.js` and `harness/spec-slices.js` list the spec files the same way. One shared helper would do.
