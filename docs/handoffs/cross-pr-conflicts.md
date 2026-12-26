---
spec: docs/specs/cross-pr-conflicts.md
---

# cross-pr-conflicts: handoff

## Plan

Reviewed 2026-12-26 by the main session. Slice 1 was planned before this file existed.

### Slice 2 (AC-4, AC-5; AC-6 after merge)

1. `harness/pr-conflicts.test.js`, AC-4: a second temp repo (`pr/1` and `pr/2` conflict in `a.md`, `pr/3` clean, `pr/4` conflicts with origin/master). Also a path with `|`, a stacked pair, the key `8` for `origin/pr/8`, no refs, and wrong option pairs.
2. `harness/pr-conflicts-docs.test.js`, AC-5: the parsed workflow, plus its guard and comment steps run in a temp folder with the `gh` stub `test-support/fixtures/conflict-autofix/gh-report.js`.
3. `scripts/pr-conflicts.mjs`: `--all --json`. Either one alone, or `--all` with `--head`, exits 2. No refs prints `{"mainConflicts":[],"comments":{}}`. Cells put each path in a code span, after replacing line breaks and escaping `\` then `|`.
4. `.github/workflows/pr-conflicts.yml`: adapted from job-alerts. The fork filter is the one in `open-pr` step 7. A guard step greps `master`'s script for `"--all"` and only gives a notice when it is missing, because slice 2's own PR runs `master`'s older script.
5. `.claude/rules/pr.md`, `docs/template-sync.md` (row 54) and the index row. `AGENTS.md`, `package.json` and the ruleset don't change.

Answers:

- Cap the files in a table row? Yes, 10, then `+<n> more`: a longer comment could pass GitHub's size limit and turn the run red.
- What does the comment say when the PR conflicts with `master`? `Not checked against other open PRs, because this one conflicts with \`master\`.`

Risk: `npm run pr:queue` refuses a PR with an unfinished check, so a waiting run can hold a PR for a short time.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-bh6bur | #283 |
| 2   | in review | claude/project-thread-ekkngv |      |

## Next session

Start line: `Run AC-6 of docs/specs/cross-pr-conflicts.md`, in the slice 2 thread or a new session from the latest `master`. No slice is left to build.

Read: AC-6 in the spec. Record its result under Results there, then set the spec and its index row to `implemented`.

Lessons:

- `git merge-tree` is always clean for a stacked pair, because the merge base is the parent PR's head. `--all` needs no ancestor check.
- The guard step in the workflow is dead code once slice 2 is on `master`.
