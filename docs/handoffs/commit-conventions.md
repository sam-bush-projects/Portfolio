---
spec: docs/specs/commit-conventions.md
---

# commit-conventions: handoff

## Plan

Reviewed 2026-12-26 by the main session. The planner had no questions.

### Slice 1 (AC-1 to AC-5), template PR 108, issue 296

1. `harness/commit-subject.test.js`: every criterion, `describe("commit-conventions")`. It spawns the script with `cleanEnv()`. AC-4 uses a temporary git repository with copies of `.githooks/commit-msg`, `.githooks/find-node.sh` and the script, `core.hooksPath` set and signing off. `pre-commit` isn't copied: it would run the whole check.
2. `scripts/commit-subject.mjs`: a command only, no exports, so an old Node can't skip its main part without a word. `--title` takes its argument as it is, `#` and empty text included. Characters are counted by code point, and control characters in a quoted subject are replaced, so stderr stays one line.
3. `.githooks/find-node.sh`: `find_node()` moved unchanged from `pre-commit`; loaded, not run. `.githooks/pre-commit` and the new `.githooks/commit-msg` (mode 755) load it from their own folder. `commit-msg` never changes folder before it uses `"$1"`.
4. `AGENTS.md`, three lines in place (Commits in Conventions, `.githooks/` in Architecture, `npm install` in Commands), and `open-pr` steps 4 and 10. The comment in `.claude/hooks/run.sh` names the new file.
5. `docs/template-sync.md`: the #108 row.

It touches 5 source files, over the size sign of 4, and stays one slice: they are one concern, and two of them only move the Node lookup.

### Slice 2 (AC-6; AC-7 after merge), template PR 109, issue 297

1. `harness/pr-title-workflow.test.js`, AC-6: triggers and permissions; the job's timeout and Dependabot skip; the title only through `env`; `open-pr` step 11.
2. `.github/workflows/pr-title.yml`, modelled on `review-verdicts.yml`: `actions/checkout@v6` with `persist-credentials: false`, `actions/setup-node@v7`, no install, then `node scripts/commit-subject.mjs --title "$PR_TITLE"`. No `merge_group` trigger, no ruleset entry and no `concurrency`.
3. `open-pr` step 11: a red `pr-title` check is fixed with `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -f title='<title>'`, with no commit.
4. `.claude/rules/pr.md`: a bullet for the check, `commit-subject` in `paths:` and the spec in the list of specs. Say that "Re-run job" reuses the old title: only editing the title helps.
5. The index row, this file and the ledger rows: #109, and #110 skipped, because the check isn't required here.

AC-7 runs after the merge, with the commands in the spec.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-qb9c5g | #311 |
| 2   | in review | claude/project-thread-eesdxn | #317 |

## Next session

No slice is left to build. Start line: `Record commit-conventions AC-7`, in a new session from the latest `master`, after slice 2 merges and the thread that opened its PR has run the live check.

Read: AC-7 in the spec, and slice 2's PR with its scratch PR.

Then: write the result in the spec's Results, and set the spec and its index row to `implemented`.

Lessons:

- The script exports nothing: a workflow or a test runs it as a command.
- The `commit-msg` hook is live as soon as a checkout has slice 1, for every commit made there.
- Re-running the `pr-title` job reuses the old title: edit the title instead.
