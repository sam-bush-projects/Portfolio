---
spec: docs/specs/evidence-based-recommendations.md
---

# evidence-based-recommendations: handoff

## Plan

Reviewed 2026-12-26 by the main session. The port of ai-bootstrap PRs 115, 116 and 117, one slice each. All tests go in `harness/evidence.test.js` (unit tier, `node:test`), in `describe("evidence-based-recommendations")`.

### Slice 1 (AC-1 to AC-4)

Files, in order:

1. `test-support/fixtures/evidence/good.md`: a valid spec. Question 1 has a `trend, judgment` row dated exactly 12 months before `evidence-date`, with another date in its URL. Question 2 has a `data` row whose command holds `\|`, and a `practice` row.
2. `harness/evidence.test.js`. Require the checker inside each test, so each fails for its own reason. Edit the fixture through a helper that asserts the text changed.
3. `harness/helpers.js`: `table()` treats `\|` as a pipe inside a cell. No other `table()` call reads a table with one.
4. `harness/spec-evidence.js`: exports `checkSpecEvidence` and `LEGACY_NO_EVIDENCE`.
5. `docs/evidence.md`: labels, options table, freshness and what the check covers. A question must start with `- `.
6. By the main session, before the implementer (`agent-scope` keeps subagents out of `docs/specs/`): `docs/specs/_template.md` and `docs/specs/README.md` (workflow step 2 and the index row).
7. `AGENTS.md`, `docs/template-sync.md` row 115, this file.

Checker rules:

- With no Limits row it returns only that error.
- An empty section, or one that starts with `None` or `- None` and has no other list item, has no questions.
- Otherwise each list item at the start of a line (`-`, `*`, `+`, `1.`) is a question; with none, the whole text is one. Only a `- ` item may have a valid table: any other form gets `has no options table`.
- A table without the exact four columns gets that one error, and the check goes on to the next question.
- Backtick spans and links are removed before looking for a trend date. The oldest date counts. Exactly the limit passes.
- An invalid `evidence-date` gets its error, and only the age check is skipped.
- Exempt: the 34 specs with questions and no table. The specs that say `None` are not exempt.

Room in `AGENTS.md`: add the Conventions bullet and the Limits row (`Trend source max age`, 12, set in `AGENTS.md`). Join the AI review and Retro job timeouts into the 10-minute CI row, keeping both phrases word for word, and join the two Status bullets for `frontend` and `backend`. About 26 bytes stay free, at 199 lines.

| AC   | Tests                                                                                                                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | no table or another header; the good fixture; `None open.` in both forms; numbered, starred and plain-text questions; this repo's specs, and that each exempt name exists               |
| AC-2 | 0 and 2 `(recommended)` rows; an unknown and an empty basis; `practice` with no link, `data` with no backticks, `trend` with no link or no date; a missing or malformed `evidence-date` |
| AC-3 | 13 months fails; 12 passes, and fails at a limit of 11; a date in a command or link doesn't count; no Limits row                                                                        |
| AC-4 | the four labels, the template's key and header, the Conventions link and the Limits row                                                                                                 |

### Slice 2 (AC-5, AC-6)

Files, in order: the tests, `write-spec` (Read first, steps 2, 3 and 7, Report), `implement-spec` step 5, `planner` (a new step 8, and the table under its report's questions), `reviewer`, one sentence in `docs/evidence.md` on what the reviewer checks, the index row, ledger row 116.

- `implement-spec` step 5: add a sentence after "Ask the human only if …" and leave that one whole. Name no other agent there, because a test reads the agent order from first mentions.
- `reviewer`: `Basis:` goes on the finding's own line. A separate line under `- None` would count as a blocking finding in `review-record`. The new step goes last, as step 11: other text refers to steps 7, 8 and 9 by number.
- Added in slice 2, from slice 1's review: in `harness/spec-evidence.js`, below the section's first line only `None open` means no questions. Its test is a row in `cases`, named with AC-1.
- No sentence may say "read" before a bare `AGENTS.md` (`harness/context-budget.js`).

| AC   | Tests                                                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| AC-5 | each file's Steps name `docs/evidence.md` and `it is judgment`; the planner's table header comes after its questions line              |
| AC-6 | the blocking and should-fix lines have `Basis:`, and each heading still starts its own line; one step names the three should-fix cases |

### Slice 3 (AC-7)

Files, in order: the tests, `docs/retros/_template.md`, `retro` (steps 1, 3 and 4, Report), `docs/retros/README.md`, then the spec's status and Results, the index row and ledger row 117.

- Template, Data: `| Lesson | Measure | Value then | Value now |`, or "None". Lessons: `| Lesson | Measure | This month |`, with the number of PRs in the value.
- Add no `##` heading to the retro template and leave the lessons log header alone: `harness/retro.test.js` fixes both.
- `docs/retros/2026-12.md` names no measure, so the next retro writes "None".

| AC   | Tests                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------- |
| AC-7 | the template's two tables and `no column measures this`; the retro steps that name a measure and compare the last |

### Answers

The planner asked nothing that changes the spec. "Where set" for the new Limits row is `AGENTS.md`, because the checker reads it there. A numbered question fails even with a table, as Behaviour says.

## Slices

| #   | State       | Branch                                   | PR   |
| --- | ----------- | ---------------------------------------- | ---- |
| 1   | merged      | `claude/evidence-slice-1-17983153966457` | #310 |
| 2   | in review   | `claude/project-thread-nj8mh1`           | #312 |
| 3   | not started |                                          |      |

## Next session

Start line: `Build slice 3 of docs/specs/evidence-based-recommendations.md`, in a new session from the latest `master`.

Read: this plan's Slice 3, `harness/evidence.test.js`, `harness/retro.test.js`, and the three retro files it edits. The template's version is ai-bootstrap PR 117. This is the last slice.

Lessons:

- `harness/specs.test.js` looks for the text `AC-n:` in the test file, so write test names out in full, never as a template string.
- `AGENTS.md` has 24 free bytes and no free line. Slice 3 doesn't need to change it.
- Follow-up, not planned: `spec-evidence.js` and `spec-slices.js` list the spec files the same way, and `spec-index.js` splits table cells with the regex `table()` now uses.
