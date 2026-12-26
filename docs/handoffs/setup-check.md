---
spec: docs/specs/setup-check.md
---

# setup-check: handoff

## Plan

Reviewed 2026-12-26 by the main session. Slices 1 and 2 merged before this file existed.

### Slice 3 (AC-10, AC-11), the port of ai-bootstrap PR 105

1. `test-support/fixtures/setup-check/edits.js`: `matching()` answers `allow_auto_merge: true`, and an `autoMerge(value)` edit changes it (`undefined` removes the field).
2. `harness/setup-check.test.js`, AC-10: on, off and hidden with a queue; on, off and hidden without one; a queue rule in a disabled ruleset or one for another branch; a queue rule in a second active ruleset. AC-11: the ledger row, inside `describe("setup-check")`.
3. `scripts/setup-check.mjs`: move the fetch and the default-branch filter out of `checkRuleset` into a helper, and pass its rulesets to a new `checkAutoMerge`. No new `gh` call, so no new failure path.
4. `docs/setup.md`: the "Allow auto-merge" row, after "Merge queue".
5. `docs/template-sync.md` (row 105). The spec index row stays `implemented`.

Answers: the planner had no questions. The row's State is `done 2026-12-26`, because the setting was read as on that day.

## Slices

| #   | State  | Branch                       | PR   |
| --- | ------ | ---------------------------- | ---- |
| 1   | merged | claude/project-thread-4ttg1v | #207 |
| 2   | merged | claude/project-thread-w2msaa | #219 |
| 3   | merged | claude/project-thread-co7xjy | #293 |

## Next session

Start line: none. Slice 3 is the last one.

Read: nothing more; the spec's Results hold the live run of slices 1 and 2.

Lessons: a cloud session can read `allow_auto_merge`, so `auto-merge` is `ok` there and not `skip` (run on 2026-12-26 with slice 3's code).
