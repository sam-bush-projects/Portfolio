---
spec: none
---

# conflict-follow-ups: handoff

## Next session

Now: no branch, nothing uncommitted, next action: port the ref fetch fix in `pr-conflicts.yml` (template PR 148), once Sam has approved its spec change.

Read: template PR 148, and here `docs/specs/cross-pr-conflicts.md`.

Lessons:

- `pr-conflicts.yml` fetches `refs/pull/<n>/head` for every open PR, and fails when GitHub has not made the ref of a PR opened seconds before. The proposed fix: retry the fetch, then skip a PR whose ref still isn't there. Found in the template (its PR 75), not seen here yet.
- The template's third follow-up, runs that `pr-conflicts.yml` cancels, doesn't apply: runs here wait in line.
