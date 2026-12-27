---
status: approved
phase: harness
packages: [root]
---

# One session per slice, with a handoff file

## Problem

`implement-spec` builds one slice per session, but nothing in the repo carries the work to the next one. The plan and the lessons stay in the session that made them, so every slice is planned again from zero, or a human keeps notes outside git. `open-pr` also keeps the building session open to watch CI, so its context fills with polling. The maintainer wants short sessions that each end at a file the next one starts from (2026-12-17). This ports the template's `session-per-slice` spec (sam-bush-projects/ai-bootstrap 52 and 55), as job-alerts did.

## Scope

In:

- `docs/handoffs/<slug>.md`, one per spec being built: the reviewed plan, the state of each slice, and what the next session needs.
- `checkHandoffs()` in `harness/handoffs.js`, run by `npm run check`.
- `implement-spec` plans the whole spec once, then reads the plan from the handoff. The `planner` can plan every slice in one run.
- `open-pr` updates the handoff and never waits on CI.
- A `## Sessions` section in `AGENTS.md`, with the template's later rule on when to hand off (ai-bootstrap 70).

Out:

- A hook that stops a second slice: not planned. A session can't count its own slices reliably; AC-6 shows whether the rule is enough.
- Handoffs for specs whose slices have all merged: not planned. Their PRs are the record.
- The template's bootstrap prompt changes (its AC-6): template-only.
- Agent models and effort: the `model-selection` port. Conflicts between open PRs: the `cross-pr-conflicts` port.
- Raising the `AGENTS.md` size cap: not planned.

## Behaviour

**The handoff file** is written from `docs/handoffs/_template.md` by the main session and committed with the slice. It has frontmatter `spec: docs/specs/<slug>.md` and three sections:

- **Plan:** `Reviewed YYYY-MM-DD by the main session.`, the plan for every slice, and the answers to the planner's questions.
- **Slices:** a table with the columns `#`, `State`, `Branch` and `PR`. `State` is `not started`, `in progress`, `in review` or `merged`.
- **Next session:** the exact start line (`Build slice <n> of docs/specs/<slug>.md`), what to read, and what this session learned.

A slice's own PR can't record its merge, so its row says `in review`. The next session checks that the PR merged and sets the row to `merged`. The PR that sets the spec to `implemented` or `superseded` deletes the file, and `checkHandoffs()` fails one that stays ([usage-handoff](usage-handoff.md)). Git history and the PRs are the record of the build. The repository is public, so a handoff holds no secrets, addresses or account IDs.

**`checkHandoffs(root)`** returns one `handoffs: docs/handoffs/<file>: <problem>` message per problem, and `[]` when there is none. It skips `_template.md`. A file with no frontmatter gives a message, not an exception.

**`implement-spec`:**

- With no handoff, it runs the `planner` for every slice, reviews the plan, writes the handoff and builds the first slice.
- With a handoff, it builds the first `not started` slice from the plan in the file, without running the `planner` or reviewing the plan again. If the slice needs something the plan doesn't cover, it updates the plan and checks it the same way. It asks the human only if that changes the approved spec or breaks a rule.
- A session that has to end mid-slice sets the row to `in progress` with its branch, and says in **Next session** which step comes next. The next session finishes that slice first.
- A spec that was partly built before this change has no handoff. The next session plans the remaining slices, and writes the merged ones as `merged` with their branch and PR.
- The handoff's row and **Next session** are written before the `reviewer` runs, because a later edit changes the reviewed tree and `review-gate` would deny the push.
- The spec index keeps its pending list. It says which criteria are proven; the handoff says which slice is next.

**When to hand off:** when the slice's PR is open, after the context has been summarized, or when it passes half the window. A session in the middle of a step finishes that step first.

**After the PR is open (slice 2).** No session polls, watches or sleeps on CI. `open-pr` reports the PR link and the CI state at that moment, then stops. Who goes on:

- **Cloud thread:** GitHub events wake the thread that opened the PR. For that PR only, it may fix a red check or a blocking finding (still at most 2 rounds), queue it under the existing queue step, and report. It never starts another slice.
- **Local session:** nothing wakes it, so it ends. A red check, or queueing the green PR, is a new session's task that starts from the handoff, the PR and the failing log. That session didn't open the PR, so it queues it only when the human asks.

Who may queue, and the `--live` rule, don't change.

**`AGENTS.md`** stays within 18,000 bytes and under 200 lines. It has 2 bytes free, so the room comes from shortening text that the skills already carry, mainly in Subagents and Skills. No rule is dropped. The worktree rule moves from Guardrails to Sessions.

## Acceptance criteria

- **AC-1:** Given the repo, when `checkHandoffs()` runs, then `docs/handoffs/_template.md` exists and it returns `[]`. Given a temp project with a handoff that has no frontmatter, has no `spec:`, names a spec file that doesn't exist, or lacks one of the three sections, then it returns exactly one message, which names the file and the problem. A project with no `docs/handoffs/` returns `[]`. Proof: `harness/session-per-slice.test.js`
- **AC-2:** Given the `implement-spec` skill and the `planner` agent, when the test reads them, then the planner's Inputs allow every slice, and the skill's steps read the plan from `docs/handoffs/<slug>.md` without planning again when the file exists, write it after the plan review when it doesn't, cover a partly built spec and an unfinished slice, set the slice's row to `in review` with its branch and write `Next session` before the `reviewer` runs, and end the session. Its Never section still forbids a second slice in the same session. Proof: `harness/session-per-slice.test.js`
- **AC-3:** Given `AGENTS.md`, when the test reads it, then a `## Sessions` section says one session per task or slice, that a building session ends at a handoff, that the plan isn't reviewed again, the three moments to hand off, and one worktree per session. Architecture has a `handoffs/` entry, and `checkContextBudget()` returns nothing with the size row still 18000. Proof: `harness/session-per-slice.test.js`
- **AC-4:** Given a temp project whose handoff has slice numbers that differ from the spec's Slices table, a state that isn't one of the four, two rows `in progress`, or an `in review` or `merged` row with no branch, when `checkHandoffs()` runs, then it returns exactly one message naming that problem. A valid table returns `[]`. Proof: `harness/session-per-slice.test.js`
- **AC-5:** Given `open-pr` and `AGENTS.md` Sessions, when the test reads them, then `open-pr` updates the handoff before the commit, reports the PR link and the CI state and stops, has no step that waits for CI, and forbids polling or sleeping on CI under Never. Both say what a woken cloud thread may do for its own PR, and that after a local session a red check is a new session's task. The existing `agent-queue`, `approval-rules` and `skills` tests pass unchanged. Proof: `harness/session-per-slice.test.js`
- **AC-6:** Given `master` after slice 2 and the next spec with two or more open slices, when each slice is built in a new session started with only the handoff's start line, then the second session builds its slice without being told the plan again, and no session builds two slices or polls CI. Live procedure.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs              | What ships                                                                                                                                                         | Est. core lines |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the handoff template and its basic check, this spec's own handoff, `implement-spec` and `planner`, and `AGENTS.md` Sessions. Includes this spec. | 390             |
| 2   | AC-4, AC-5, AC-6 | The slice table rules in the check, and `open-pr` without CI watching.                                                                                             | 220             |

Slice 1 ports ai-bootstrap 52 and slice 2 ports 55. The "never wait on CI" rule ships with slice 2, so that `AGENTS.md` and `open-pr` never disagree on `master`.

Size sign: slice 1 changes more than 4 files, but they are one rule and the text that states it. Splitting them would leave a handoff that no skill reads.

## Open questions

- Is the plan made once for the whole spec, or for each slice? Default: once, for every slice, as in the template and job-alerts. Today each slice gets its own plan; [vertical-slices](vertical-slices.md) noted that one plan needed handoff files first.
- Who goes on once the PR is open? Default: the split in Behaviour, which Sam chose for job-alerts on 2026-12-24. The cost is that a local session no longer queues its own PR: Sam asks a new session to, or queues it.
- Where does the handoff live? Default: `docs/handoffs/<slug>.md`, committed with the slice, so local and cloud sessions both see it.

## Decisions

- 2026-12-26: Drafted from the template's spec and job-alerts' port.
- 2026-12-26: Approved by Sam with every default: one plan for the whole spec, the cloud and local split after the PR is open, and handoffs in `docs/handoffs/<slug>.md`.
- 2026-12-26: Sam agreed to two changes, recorded in [usage-handoff](usage-handoff.md): a finished handoff is deleted instead of kept, and AC-1 no longer needs this spec's own handoff to exist. The text here was corrected on 2026-12-27.

## Dependencies

- `vertical-slices`, `approval-rules`, `context-budget`, `agent-queue` and `pre-push-review`: all built.
- The `model-selection` and `cross-pr-conflicts` ports run at the same time and also edit the skills and `AGENTS.md`. Whichever merges second merges `master` first.

## Results

AC-6: not run yet.
