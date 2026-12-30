---
status: implemented
phase: harness
packages: [root]
evidence-date: 2026-12-30
---

# retro-review-rounds: read review rounds from the PR description

## Problem

The "Review rounds" column of `npm run retro:collect` counts comments by `github-actions[bot]`. Reviews now run in the session and leave no comment, so the column misses them. It counts the `pr-conflicts` comment instead. For the 149 PRs merged from 2026-12-01 to 2026-12-29 it shows 8 rounds, all 8 of them conflict comments. The descriptions of 65 of those PRs state their rounds, 82 in all. The monthly retro therefore can't see whether reviews take more or fewer rounds. Ported from slice 2 of the template's `retro-collect-week` spec (`sam-bush-projects/ai-bootstrap` PR 141).

## Scope

In:

- `scripts/retro-collect.mjs`: review rounds come from the `Reviewer (in session):` line of the PR description.
- `docs/retros/README.md`: where the number comes from.

Out:

- `--until` and the calendar window → already here ([learning-loop](learning-loop.md)).
- What the reviewer line may say → [review-verdicts](review-verdicts.md).
- Past retros in `docs/retros/` → not edited. Their review rounds can't be compared with the next retro's.

## Behaviour

- The number comes from the line that starts with `Reviewer (in session):`, after an optional bullet. Text in an HTML comment doesn't count. A comment mark inside inline code opens no comment.
  - `not run` right after the colon gives `0`, also when the line has a number.
  - `round <n>`, `<n> rounds` or `1 round` gives `<n>`; with several, the highest. A number just before `round <n>` is not a count: `slice 1 round 2` gives `2`.
  - Anything else, or no such line, is unknown: `?` in the table and `null` in the JSON.
  - Known gaps, all rare: `round 1 of 2 rounds` gives `2`, because the highest number wins. A comment mark in a fenced code block, or in inline code over several lines, opens a comment.
- **Totals:** `review_rounds` adds up the known numbers. The totals line says how many PRs are unknown: `82 review rounds (84 PRs state none)`. With none unknown, the part in brackets is left out. The JSON totals gain `review_rounds_unknown`.
- **Needs a look:** more than 2 rounds, as today. An unknown number raises no flag.
- Comments by `github-actions[bot]` no longer count as review rounds. They still count under "Bot comments", the opt-in CI reviewer's included.
- No new `gh` call: the list of PRs already has each description.

This replaces parts of older criteria. It is recorded only here, because a PR may touch only one spec:

- [learning-loop](learning-loop.md) AC-5: review rounds no longer count `github-actions[bot]` comments. Its bot-comment half stays.
- [learning-loop](learning-loop.md) AC-6: the PR with three review rounds states them in its description.
- The [conflict-autofix](conflict-autofix.md) decision of 2026-12-24, that its own comment is no review round, holds without a special case.

The tests of those criteria change to match.

## Acceptance criteria

- **AC-1:** Given a description with a comment mark in inline code above `- Reviewer (in session): pass, round 2 of 2`, when the collector runs, then the PR shows `2`. Given `pass, 3 rounds`, then `3`; `pass, 1 round`, then `1`; `no blocking findings in round 1 or round 2`, then `2`; `3 rounds, the finding from round 1 is fixed`, then `3`; `not run: only Markdown, as in round 1`, then `0`; `pass, round 2 of 2; e2e not run`, then `2`. Given a sentence that only mentions the line, a comment around it, the unfilled PR template, no such line or no description, then `?`, and `null` with `--json`. Proof: `harness/retro-collect.test.js`
- **AC-2:** Given a PR whose description says `round 1 of 2` and that has three `github-actions[bot]` comments, when the collector runs, then it shows 1 review round and 3 bot comments. Proof: `harness/retro-collect.test.js`
- **AC-3:** Given PRs that state 3, 2 and 0 rounds and one that states none, when the collector runs, then only the first is flagged, with `3 review rounds`, the totals line has `5 review rounds (1 PR states none)`, and the JSON totals have `review_rounds: 5` and `review_rounds_unknown: 1`. Proof: `harness/retro-collect.test.js`
- **AC-4:** Given the finished branch and `gh` signed in, when `npm run retro:collect -- --since 2026-12-01 --until 2026-12-29` runs before the PR opens, then it lists 149 PRs and its totals line has `82 review rounds (84 PRs state none)`; #334 shows 2, #306 shows 1, #290 shows 0 and #312 shows `?`. Live procedure.

## Slices

One slice is one PR, and every criterion is in exactly one slice. Estimates include tests. See Slice rules in [README.md](README.md).

| #   | ACs                    | What ships                                                                                        | Est. core lines |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the new reading, its totals and flag, the tests, the README and the ledger row. | 280             |

## Open questions

- **Where do review rounds come from?** Default: A.

  | Option                                        | Basis          | Evidence                                                                                                                                                                 | Source                                                                  |
  | --------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
  | **A. The PR description only (recommended)**  | data, judgment | All 8 rounds counted for 2026-12-01 to 2026-12-29 are `pr-conflicts` comments; none is a review. The description is where `open-pr` records the review, as the template. | `npm run retro:collect -- --since 2026-12-01 --until 2026-12-29 --json` |
  | B. The description, plus CI reviewer comments | judgment       | Also counts a review started with the `ai-review` label, but every new bot comment needs another exception, which is how the 8 wrong rounds came in.                     |                                                                         |

## Decisions

- 2026-12-30: drafted from the template's `retro-collect-week` spec, slice 2 (PR 141).
- 2026-12-30: approved by Sam with the default: review rounds come from the PR description only.
- 2026-12-30: Sam approved counting `1 round` as `1`, so the review-rounds rule and AC-1 changed after slice 1 merged (the template's PR 146). The known gaps are written down too. A number just before `round <n>`, as in `slice 1 round 2`, is not a count.

## Dependencies

- [learning-loop](learning-loop.md) and [retro-collect-accuracy](retro-collect-accuracy.md) (implemented): the collector.
- [review-verdicts](review-verdicts.md): the check that keeps the reviewer line in each description.

## Results

- AC-1 to AC-3: pass. `harness/retro-collect.test.js`, `retro-review-rounds`. All failed before the change.
- AC-4: pass. 2026-12-30, cloud thread with `gh` signed in, on the finished branch before the PR: `npm run retro:collect -- --since 2026-12-01 --until 2026-12-29`. 149 PRs, `82 review rounds (84 PRs state none)`. #334 shows 2, #306 shows 1, #290 shows 0 and #312 shows `?`.
- AC-4 again: pass, with the same numbers. 2026-12-30, after the `1 round` change.
