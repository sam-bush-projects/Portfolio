---
spec: none
---

# conflict-follow-ups: handoff

## Next session

Now: no branch, nothing uncommitted, next action: once the template has fixed them, port two fixes, each its own PR: the ref fetch in `pr-conflicts.yml`, and the lost last newline in `conflict-autofix.yml`.

Read: the template's `docs/handoffs/cross-pr-conflicts.md`, which tracks both fixes, and here `docs/specs/cross-pr-conflicts.md` and `docs/specs/conflict-autofix.md`.

Lessons:

- `pr-conflicts.yml` fetches `refs/pull/<n>/head` for every open PR, and fails when GitHub has not made the ref of a PR opened seconds before. The proposed fix: retry the fetch, then skip a PR whose ref still isn't there. Found in the template (its PR 75), not seen here yet.
- Claude's merge in `conflict-autofix.yml` can drop a file's last newline, and it can't run Prettier, so the PR's `check` goes red. The proposed fix: the prompt says to keep each file's final newline. Found in job-alerts (its PR 166), not seen here yet.
- The template's third follow-up, runs that `pr-conflicts.yml` cancels, doesn't apply: runs here wait in line.
