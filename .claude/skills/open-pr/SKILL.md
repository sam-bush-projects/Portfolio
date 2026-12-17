---
name: open-pr
description: Use when work on a branch is ready for review and the human has asked for a PR. Commits named files, opens the PR from the template, watches CI (at most 2 fix rounds), and hands the merge to a human.
---

# Open a pull request

## Read first

- `AGENTS.md`: Definition of done, Boundaries, Pull requests and Limits.
- `.github/pull_request_template.md`: the PR body layout.
- The spec the work implements, in `docs/specs/`.
- The CI workflows in `.github/workflows/`: `check`, `integration`, `e2e`.

## Steps

1. Before any work, start from the latest `master`: run `git fetch origin master`, then `git switch --no-track -c <branch> origin/master`. If the session must keep its branch name and that branch's last PR merged, first check that `git log --oneline origin/master..HEAD` prints nothing; if it prints commits, stop and ask the human.
2. Check the human asked for a commit and PR. Check the branch is not `master`. If it is, create a branch first.
3. Run `npm run check`. For frontend changes, also run `npm run build`; run `npm run test:int` or `npm run test:e2e` when those tiers changed.
4. Stage named files only (`git add <file> …`). Write the message to a file, with a prefix such as `feat:`, `fix:` or `docs:`. Cloud sessions already commit as `Claude <noreply@anthropic.com>`, so run `git commit -F <file>`. If `git config user.email` is anything else, you are in a local session: run `git commit --author "Claude <noreply@anthropic.com>" -F <file>`. The commit stays signed by the human's key; only the author field changes. Add no trailer and no attribution line. The pre-commit hook runs the check; if it fails, fix the step it names.
5. Run `git show --stat HEAD`. The message and the file list must match what you staged. If they don't, fix it with a new commit before pushing.
6. Push the branch (`git push -u origin <branch>`).
7. Write the PR body from `.github/pull_request_template.md`, heading by heading: what changed and why, the `Spec:` line, the AC table, the commands run with results, Risks (skipped checks and why, and every step only a human can do, with exact commands) and the Reviewer checklist. Write "None" where a section doesn't apply.
8. Fix reviewer should-fix findings, or list each one you don't fix under Risks with a reason or a follow-up.
9. Open the PR against `master`.
10. Watch CI until every check has finished. If a check fails, find the root cause from its log, fix it and run the check locally. Do this at most **2** CI fix rounds, then stop and ask a human.
11. Mark the PR draft before pushing a fix to it: `gh pr ready <n> --undo`, or in cloud sessions where `gh pr` is unavailable, `gh api -X POST repos/{owner}/{repo}/pulls/<n>/ccr/convert_to_draft`. Tell the human it is draft while you fix it, push the fix, and mark it ready (`gh pr ready <n>`) once the fix's checks are green.
12. Wait for the AI review comment (`.github/workflows/ai-review.yml`). Fix its Blocking findings only, in the same CI fix-round limit, and handle its should-fix findings as in step 8. Reply to the rest without pushing. If the job skipped for lack of a secret, say so.
13. When CI is green, hand the merge to a human. Say the PR is ready, and list any live procedures that run after merge.

## Never

- Merge, approve, or enable auto-merge.
- Push to `master`, force-push, or rewrite history on a shared branch.
- Skip the pre-commit hook with `--no-verify`, or use `git commit -a`.
- Skip, disable or loosen a test to get CI green; push an empty commit or close and reopen the PR to re-run CI.
- Commit `.env` files, secrets or credentials.
- Add a label that marks a database migration as reviewed.

## Stop and report if

- CI is still red after 2 fix rounds.
- A failure is outside this PR's diff (red on `master` too), or needs a secret, setting or label only a human can add.
- The push is refused or the branch has new commits you didn't make.
- The session keeps its branch name, its last PR merged, and `git log --oneline origin/master..HEAD` prints commits.

## Report

```
PR: <url>   Branch: <branch>   Head: <sha>
Commands run: <command> → <result>
CI: check <✅/❌>, integration <…>, e2e <…>, CodeQL <…>
Fix rounds used: <0–2>
AI review: <blocking findings fixed, or "no reviewer yet">
Risks: <each human-only step (secret, setting, label, live procedure), with the exact commands the human runs>
Ready to merge: <yes — a human merges / no — why>
```
