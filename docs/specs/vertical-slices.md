---
status: implemented
phase: harness
packages: [root]
---

# vertical-slices: build and ship every spec in thin end-to-end slices

## Problem

A spec here is one batch of criteria. The template has no slicing step, the agents run once over every criterion, and nothing measures a PR's size: [pre-push-review](pre-push-review.md) slice 1 changed 860 lines. The human who merges gets PRs that are hard to review. Ported from the `vertical-slices` and `slice-sizing` specs of the template repo (`sam-bush-projects/ai-bootstrap`). They are ported together, so Portfolio never gets the single 400-line stop that `slice-sizing` replaced.

## Scope

In:

- A `## Slices` section in `docs/specs/_template.md`, slice rules in `docs/specs/README.md`, and a checker that `npm run check` runs.
- Limits rows for the size target, the hard cap and the criteria per slice.
- `npm run slice:size`, an `open-pr` stop over the cap, and a `Slice:` line in the PR template.
- Size signs, which judge a slice by its shape before its line count.
- `write-spec`, `planner`, `test-writer`, `implementer` and `reviewer` work on one slice, and a new `implement-spec` skill runs them.
- `retro-collect` gets a `Core lines` column and flags follow-up PRs.

Out:

- **Golden slice, and the rule that shared invariants live in domain modules:** a later spec, once a Portfolio feature has been built in slices. Handlers live in `createApp.js`, so there is nothing real to name yet.
- **Handoff files in the repo, and ending the session instead of watching CI:** a port of the template's `session-per-slice` spec.
- **Slices tables for existing specs:** not planned. They are exempt by name.
- **The template's bootstrap prompt and example spec:** template only.

## Behaviour

**Slices table.** Under `## Slices`, with the columns `#`, `ACs`, `What ships` and `Est. core lines`. One slice is one PR. Slice 1 is the walking skeleton, the thinnest path that touches every part the spec needs, and its `What ships` starts with `Walking skeleton:`.

**Checker.** `checkSpecSlices(specsDir, agentsMd)` in `harness/spec-slices.js` returns one message per problem, naming the spec file and the slice. `LEGACY_UNSLICED` in the same file lists the exempt specs: every spec on `master` when slice 1 merges, plus `public-cutover` (open in PR 197).

**Limits.** `Core lines per slice` = 400 is the target: the checker fails a slice estimated over it. `Core lines per slice, hard cap` = 600 is the stop for a built slice. `Acceptance criteria per slice` = 5. The code reads all three from the `AGENTS.md` Limits table.

**Core lines.** Additions plus deletions in `git diff -w --numstat` from the merge base to the working tree, plus every line of untracked files that git doesn't ignore. `package-lock.json` and files under `test-support/fixtures/` don't count.

**`npm run slice:size [-- --base <ref>]`** (default `origin/master`) runs `scripts/slice-size.mjs` and prints one line. `README.md` and `_template.md` in `docs/specs/` don't count as specs.

| Case                                 | Output                                                                            | Exit |
| ------------------------------------ | --------------------------------------------------------------------------------- | ---- |
| Within target, at most one spec      | `slice-size: <n> core lines (target 400, cap 600), specs touched: <list or none>` | 0    |
| Over target, within cap              | the same line, then ` — over target: say why it is one slice under Risks`         | 0    |
| Over cap, or more than one spec      | the same line, then ` — over cap`, ` — more than one spec`, or both               | 1    |
| Git fails, or a Limits row is absent | nothing on stdout; one `slice-size:` line on stderr                               | 2    |

**Size signs.** `docs/specs/README.md` lists them. A slice that shows one is split or merged, or the plan or PR says why it stays.

- Too big: **Two intents** (two behaviours a user would ask for separately), **Wide context** (more than 4 source files outside tests and docs, or two unrelated areas), **Generic helper inside the slice**, **Heavy test setup** (more than 3 fakes of external dependencies at once).
- Too small: **Pass-through** (code that only forwards, with no criterion of its own), **Copied boilerplate** (the same validation or mapping in several small files).

**`implement-spec`.** One session builds one slice: the first one whose criteria the index row marks pending. It runs `planner` for that slice, waits for a human to approve the plan, then runs `test-writer`, `implementer` and `reviewer`. It takes the slice's criteria off the pending list, asks whether to commit and open the PR through `open-pr`, and ends. The next slice starts in a new session.

**Follow-up PR.** A PR whose title starts with `Record`, in any case and after an optional prefix such as `docs(specs):`. The reason `follow-up PR` puts it under "Needs a look".

## Acceptance criteria

- **AC-1:** Given `docs/specs/_template.md`, when the test reads it, then `## Slices` follows `## Acceptance criteria` and holds a table with the four columns. `docs/specs/README.md` has a `## Slice rules` section that names the walking skeleton and the three Limits rows. Proof: `harness/vertical-slices.test.js`
- **AC-2:** Given a good spec, when `checkSpecSlices()` runs, then it returns no messages. Given a spec with one of these problems, it returns exactly one message naming the file and the problem: no Slices table, a criterion in no slice, a criterion in two slices, an unknown criterion, more than 5 criteria, an estimate over 400 or not a number, a slice 1 that isn't a walking skeleton. An exempt spec returns none. Proof: `harness/vertical-slices.test.js`
- **AC-3:** Given the repo's `docs/specs/`, when `npm run check` runs, then `checkSpecSlices()` returns no messages, and `vertical-slices` is not exempt. Proof: `harness/vertical-slices.test.js`
- **AC-4:** Given `AGENTS.md`, when the test reads it, then Limits has `Core lines per slice` = `400` and `Acceptance criteria per slice` = `5`, and Conventions says "One slice per PR". Given a copy with the target at 100, the good spec fails on core lines. Given a copy without a row, the checker returns one message naming that row. Proof: `harness/vertical-slices.test.js`
- **AC-5:** Given `write-spec`, when the test reads it, then a step groups the criteria into slices with slice 1 as a walking skeleton, the approval step shows the Slices table, and Stop and report if covers a slice over a limit that can't be split. Proof: `harness/vertical-slices.test.js`
- **AC-6:** Given a temp git repo with a 40-line tracked change, a 10-line untracked file, a 3,000-line `package-lock.json` change, a 500-line `test-support/fixtures/` change and a line whose only change is its indentation, when `slice-size.mjs --base <ref>` runs, then it prints `slice-size: 50 core lines (target 400, cap 600), specs touched: none` and exits 0. A commit that lands on the base after the branch was cut changes nothing. Proof: `harness/slice-size.test.js`
- **AC-7:** Given the same repo, when the change is 450 lines, then the line ends with the over-target text and the exit code is 0. At 650 lines it ends with ` — over cap` and exits 1. With two specs changed it names both, ends with ` — more than one spec` and exits 1. With an unknown base ref, or without the cap row, stdout is empty, stderr has one `slice-size:` line and the exit code is 2. Proof: `harness/slice-size.test.js`
- **AC-8:** Given `open-pr`, the PR template, `package.json` and `AGENTS.md`, when the test reads them, then `open-pr` runs `npm run slice:size` before the commit, explains an over-target slice under Risks without stopping, and stops to ask the human on exit 1. The template's Spec section has a `Slice: <n> of <m>` line and its Risks comment names slice size. `package.json` has `slice:size`, Commands lists it, and Limits has `Core lines per slice, hard cap` = `600`. Proof: `harness/slice-size.test.js`
- **AC-9:** Given `docs/specs/README.md` and `write-spec`, when the test reads them, then Slice rules has a `### Size signs` section with the six signs by name, and the slicing step in `write-spec` checks them. Proof: `harness/vertical-slices.test.js`
- **AC-10:** Given `planner.md`, `test-writer.md` and `implementer.md`, when the test reads them, then each one's Inputs names the slice. The planner orders files as tests, source, docs, and its Report has a line for the slice, its estimate and its size signs. The test-writer writes tests for that slice's criteria only. Proof: `harness/vertical-slices.test.js`
- **AC-11:** Given `reviewer.md`, when the test reads it, then its Inputs are still only the spec path and the base ref, and its Steps find the slice from the Slices table, measure with `git diff -w --numstat <base>...HEAD`, and report under Should-fix: changes outside the slice, a second concern, a size sign, and core lines over the cap. Proof: `harness/vertical-slices.test.js`
- **AC-12:** Given `.claude/skills/implement-spec/SKILL.md`, when the test reads it, then it stops on a spec that isn't approved, gets the plan approved by a human, runs the four agents in order for one slice, passes the reviewer only the spec path and the base ref, asks before committing through `open-pr`, and its Never forbids a second slice in the same session. `AGENTS.md` Skills lists it, and the `skills` and `learning-loop` tests expect six skills. Proof: `harness/vertical-slices.test.js`
- **AC-13:** Given a fixture PR with 30 changed lines in source, 2,000 in `package-lock.json` and 100 under `test-support/fixtures/`, when the collector runs, then the table's `Core lines` cell is 30 and the JSON has `core_lines: 30`. Every `gh` call is still a GET. Proof: `harness/retro-collect.test.js`
- **AC-14:** Given PRs titled `docs(specs): record AC-9`, `Record AC-5` and `feat: add a record page`, when the collector runs, then the first two are under "Needs a look" with `follow-up PR`, and the third isn't. Proof: `harness/retro-collect.test.js`
- **AC-15:** Given slice 4 is merged, when the human runs `npm run retro:collect -- --since <slice 1 merge date>`, then every PR for this spec shows 600 core lines or fewer. Live procedure.

## Slices

| #   | ACs                          | What ships                                                                                                                                    | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the template has Slices, `npm run check` enforces them, and `write-spec` writes them. Includes this spec (about 100 lines). | 380             |
| 2   | AC-6, AC-7, AC-8             | PR gate: `npm run slice:size`, the cap, the `open-pr` stop and the PR template's `Slice:` line.                                               | 340             |
| 3   | AC-9, AC-10, AC-11, AC-12    | Build loop: the agents and the new `implement-spec` skill plan, build and review one slice, judged by the size signs.                         | 350             |
| 4   | AC-13, AC-14, AC-15          | Measure: the retro's `Core lines` column, the follow-up flag and the live check.                                                              | 140             |

## Open questions

- Which size limits? Default: the template's, a 400-line target, a 600-line cap and 5 criteria per slice.
- Who approves the plan when each slice has its own session? Default: a human approves a short plan per slice, as in `pre-push-review`. The other option is one plan for the whole spec, which needs handoff files first.
- May slice 3 change the `skills` and `learning-loop` tests from five skills to six? Default: yes. The change is recorded under Decisions here, not in those two specs, because a PR may touch only one spec.

## Decisions

- 2026-12-22: Approved by Sam with every default: 400-line target, 600-line cap, 5 criteria per slice; a human approves a short plan per slice; slice 3 changes the `skills` and `learning-loop` tests from five skills to six.
- 2026-12-23: Approved by Sam with the slice 3 plan: `implement-spec` takes the slice's criteria off the pending list before the reviewer runs, not after. Editing the index after a passing review changes the tree, so `review-gate` would ask for a second review.

## Dependencies

- `specs-first`, `subagents`, `skills`, `pr-hygiene`, `pre-push-review` and `learning-loop`: all merged. This spec changes files each of them owns.

## Results

Live-procedure results, recorded after merge.

Recorded 2026-12-23 in a cloud session (Node 22.24.0), from `master` at `70f68f1`.

| AC            | Result                                                                                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-14 | ✅ `harness/vertical-slices.test.js`, `harness/slice-size.test.js` and `harness/retro-collect.test.js` pass in `npm run check`                                                                        |
| AC-15         | ✅ `npm run retro:collect -- --since 2026-12-23` after slice 4 merged. `Core lines` per PR: slice 1 (#198) 377, slice 2 (#201) 331, slice 3 (#202) 310, slice 4 (#203) 175. All are under the 600 cap |
