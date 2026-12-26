---
status: implemented
phase: harness
packages: [root]
---

# retro-collect-accuracy: count only real hand fixes and real CI failures

## Problem

`npm run retro:collect` flags PRs that need no attention, so the owner's monthly retro starts from the wrong list. Among the 94 PRs merged from 2026-12-13 to 2026-12-26, the `human commit after an agent commit` flag on #231, #262, #263 and #269 comes only from the merge commit of GitHub's "Update branch" button. The same button and Dependabot make #196 look like human work. A run that a newer push cancelled counts as red. Ported from the template's spec of the same name (`sam-bush-projects/ai-bootstrap` PR 106).

## Scope

In, all in `scripts/retro-collect.mjs`:

- a merge commit is never a human commit;
- a bot's commit is never a human commit;
- a cancelled run is not a red run.

Out:

- Escaping `\` before `|` in table cells: already done here, and proved by [learning-loop](learning-loop.md) AC-7.
- Telling an expected failure from a real one: the retro reads the log.
- Re-counting past retros: past files in `docs/retros/` are not edited. Their numbers can't be compared with the next retro's.

## Behaviour

- **Agent commit:** unchanged, and decided first. A merge by an agent, such as conflict autofix's, still counts as an agent commit ([conflict-autofix](conflict-autofix.md) AC-8).
- **Merge commit:** a commit with two or more entries in the REST `parents` list. If it isn't an agent's, it counts in neither column and never sets the `human commit after an agent commit` flag. A commit with no `parents` field is not a merge.
- **Bot commit:** the author email ends with `[bot]@users.noreply.github.com`, ignoring case. If it isn't an agent's, it counts in neither column and never sets the flag.
- **Red run:** conclusion `failure`, `timed_out` or `action_required`. A `cancelled` run still counts under CI runs.
- CI runs on merge and bot commits still count.
- The columns, the JSON keys, the thresholds and the exit codes do not change.

## Acceptance criteria

- **AC-1:** Given a PR with an agent commit, then a commit with two `parents` and a human author, when the collector runs, then the PR shows 1 agent commit, 0 human commits and no `human commit after an agent commit` flag, and the check runs of both commits count. Given an agent commit, then a one-parent human commit titled `Merge duplicate rows`, then it shows 1 human commit and the flag. Proof: `harness/retro-collect.test.js`
- **AC-2:** Given a PR with one `success` and two `cancelled` check runs, when the collector runs, then it shows 3 CI runs, 0 red runs and no red-run flag. Given one `failure`, one `timed_out` and one `action_required`, then it shows 3 red runs and the flag `3 red CI runs`. Proof: `harness/retro-collect.test.js`
- **AC-3:** Given a PR with an agent commit, then commits by `49699333+dependabot[bot]@users.noreply.github.com` and by the same address in mixed case, when the collector runs, then it shows 1 agent commit, 0 human commits and no `human commit after an agent commit` flag. Proof: `harness/retro-collect.test.js`
- **AC-4:** Given a PR with an agent commit, then a two-parent commit by `209825114+claude[bot]@users.noreply.github.com`, when the collector runs, then it shows 2 agent commits and 0 human commits. Proof: `harness/retro-collect.test.js`
- **AC-5:** After merge, run `npm run retro:collect -- --since 2026-12-13` where `gh` is signed in. PRs #231, #262, #263 and #269 show 0 human commits and no `human commit after an agent commit` flag, #196 shows 0 human commits, and #190 and #262 show 0 red runs. Live procedure.

## Slices

| #   | ACs                          | What ships                                                                  | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the three counting fixes, their tests and the ledger row. | 150             |

## Open questions

- Should an agent's merge commits stop counting too, as in the template? Default: no. That would change what [conflict-autofix](conflict-autofix.md) AC-8 promises, and an agent commit never raises a flag by itself.
- Should bot commits get their own column? Default: no. They need no retro.

## Decisions

- 2026-12-26: drafted from the template's `retro-collect-accuracy` spec (PR 106).
- 2026-12-26: approved by Sam with every default: an agent's merge commits still count as agent commits, and bot commits get no column of their own.
- 2026-12-26: this replaces two lines of `learning-loop` Behaviour: "by a human (the rest)" no longer includes merge and bot commits, and `cancelled` is no longer a red run. It also narrows "Everything else is a human commit" in `agent-commits` Behaviour the same way. The draft promised a pointer there. It is recorded only here, because a PR may touch only one spec (main session).

## Dependencies

- [learning-loop](learning-loop.md) (implemented): the collector. No criterion of it changes.
- [agent-commits](agent-commits.md) and [conflict-autofix](conflict-autofix.md) (implemented): how an agent commit is recognised.

## Results

- AC-1 to AC-4: pass. `harness/retro-collect.test.js`, `retro-collect-accuracy`. The first AC-1 and AC-2 tests and AC-3 failed before the change; the others are guards that passed.
- AC-5: pass. 2026-12-26, cloud thread with `gh` signed in, after [#306](https://github.com/sam-bush-projects/Portfolio/pull/306) merged (`master` at 334c6b1): `npm run retro:collect -- --since 2026-12-13`. #231, #262, #263 and #269: 0 human commits, no `human commit after an agent commit` flag. #196: 0 human commits. #190 and #262: 0 red runs. Totals: 95 PRs, 0 human commits, 9 red runs. A second thread ran it again the same day with the same result.
