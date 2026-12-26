---
spec: docs/specs/retro-collect-accuracy.md
---

# retro-collect-accuracy: handoff

## Plan

Reviewed 2026-12-26 by the main session. The port of ai-bootstrap PR 106.

AC → test map. All in `harness/retro-collect.test.js`, `describe("retro-collect-accuracy")` nested next to `agent-commits`. PRs 40 to 45 are merged and updated on 2026-12-18, a day no other test's window covers, and sit in `pulls` between `...slicePulls` and PR 24 (newest first):

| AC   | Test                                                                        | Fixture                                                    | Before the fix |
| ---- | --------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------- |
| AC-1 | a two-parent human commit counts in neither column; its CI runs still count | PR 40: agent, then a merge with a human email              | fails          |
| AC-1 | a one-parent human commit titled `Merge duplicate rows` is counted, flagged | PR 41: agent, then that commit                             | passes (guard) |
| AC-2 | cancelled runs count under CI runs but are not red                          | PR 42: `success`, `cancelled`, `cancelled`                 | fails          |
| AC-2 | `failure`, `timed_out` and `action_required` are red, flag `3 red CI runs`  | PR 43: those three                                         | passes (guard) |
| AC-3 | Dependabot commits count in neither column, in any letter case              | PR 44: agent, then Dependabot twice, the second mixed case | fails          |
| AC-4 | a `claude[bot]` merge counts as an agent commit                             | PR 45: agent, then a two-parent `claude[bot]` commit       | passes (guard) |
| AC-5 | live procedure, after merge                                                 | none                                                       | n/a            |

Files, in order:

1. `harness/retro-collect.test.js`: the fixture PRs, an optional `parents` argument for `commit()` that is left out when not passed, and the tests.
2. `scripts/retro-collect.mjs`: `cancelled` leaves `RED`; a bot-email pattern; `isHuman` is not an agent, not a merge and not a bot. `human_commits` and the flag use it. The agent rule and the check-run loop stay as they are.
3. `docs/retros/README.md`: what counts as a human commit and a red run.
4. By the main session: the index row, the spec's Results, `docs/template-sync.md` row 106.

Answers: the stale reason in `open-pr` step 6 (a local merge "would count as a human commit") stays; it is outside the spec's Scope and goes under the PR's Risks.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | in review | `claude/project-thread-00hznm` | #306 |

## Next session

No slice is left to build.

Start line: `Record the AC-5 result of docs/specs/retro-collect-accuracy.md`, in a new session from the latest `master`, after the PR merges.

Read: AC-5 in the spec. Record the result under Results and set the spec to `implemented`.

Lessons: a pointer in an older spec makes `slice:size` exit 1; record the change in the new spec's Decisions. `claude[bot]` also matches the bot-email pattern, so the agent rule has to win. `conflict-autofix` AC-8 fails if it doesn't.
