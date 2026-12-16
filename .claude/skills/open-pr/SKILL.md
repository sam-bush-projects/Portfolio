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

1. Check the human asked for a commit and PR. Check the branch is not `master`. If it is, create a branch first.
2. Run `npm run check`. For frontend changes, also run `npm run build`; run `npm run test:int` or `npm run test:e2e` when those tiers changed.
3. Stage named files only (`git add <file> …`). Write the message to a file, with a prefix such as `feat:`, `fix:` or `docs:`. Cloud sessions already commit as `Claude <noreply@anthropic.com>`, so run `git commit -F <file>`. If `git config user.email` is anything else, you are in a local session: run `git commit --author "Claude <noreply@anthropic.com>" -F <file>`. The commit stays signed by the human's key; only the author field changes. Add no trailer and no attribution line. The pre-commit hook runs the check; if it fails, fix the step it names.
4. Push the branch (`git push -u origin <branch>`).
5. Write the PR body from `.github/pull_request_template.md`. Include: the spec link; what changed; the commands run, with results; checks you skipped and why; and **Risks**, with every step only a human can do.
6. Open the PR against `master`.
7. Watch CI until every check has finished. If a check fails, find the root cause from its log, fix it, run the check locally, and push. Do this at most **2** CI fix rounds, then stop and ask a human.
8. Wait for the AI review comment (`.github/workflows/ai-review.yml`). Fix its Blocking findings only, in the same CI fix-round limit. Reply to the rest without pushing. If the job skipped for lack of a secret, say so.
9. When CI is green, hand the merge to a human. Say the PR is ready, and list any live procedures that run after merge.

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
