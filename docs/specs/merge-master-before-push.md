---
status: approved
phase: harness
packages: [root]
---

# merge-master-before-push: no push of a branch that is behind master

## Problem

An agent branches from `origin/master` once, at the start of a task, and never looks at `master` again. When another PR merges in the meantime, a conflict shows up only on GitHub, after the push, and the review and `npm run check` never saw the merged result. The maintainer wants the agent to merge the latest `master` into its branch before every push, so that conflicts are resolved in session. Ported from the template's `merge-main-before-push` spec (`sam-bush-projects/ai-bootstrap`); [pre-push-review](pre-push-review.md) and [pr-hygiene](pr-hygiene.md) left it for later.

## Scope

In:

- A new check in the `review-gate` hook: deny `git push` when a pushed source doesn't contain the local `origin/master`.
- `open-pr`: fetch and merge `master` after the commit and before the review, for a new PR and for every fix to an open one, with rules for conflicts.
- Docs: the `review-gate` rows in `AGENTS.md` and `.claude/rules/hooks.md`, and a known gap in the latter.

Out:

- Rebasing onto `master` → never: it rewrites pushed history and needs a force-push, which `merge-guard` denies.
- Fetching inside the hook → not planned: hooks stay offline. `open-pr` fetches just before it merges.
- Warning about conflicts with other open PRs → the template's `cross-pr-conflicts`, a separate port.
- Conflicts that appear after the push → [conflict-autofix](conflict-autofix.md).
- Stacked slices → not needed: `implement-spec` doesn't start a slice while the previous one's PR is open.

## Behaviour

**review-gate, new check.** For each source a push sends (the same sources as today):

- It runs `git merge-base --is-ancestor refs/remotes/origin/master <src>` in the repository being pushed.
- Exit 1 (not an ancestor) denies with: `review-gate: denied: <src> is behind origin/master. Run git fetch origin master and git merge --no-edit origin/master, resolve any conflicts, run npm run check, review again, and push again.`
- Any other failure, such as a missing `origin/master`, denies as a git error that names `origin/master` (fails closed).
- It runs before the review-record check, so the agent merges first and reviews once, on the merged tree.
- It reads the local ref only, so a stale `origin/master` passes. The merge queue, which tests the PR merged with `master`, is the backstop.
- Deletions push no content and stay allowed. `PORTFOLIO_REVIEW_GATE=off` still allows every push.

**open-pr, start of step 6 (after the commit, before the reviewer).** The tree is clean there, so git doesn't refuse the merge because of uncommitted work. No step is added or renumbered.

```sh
git fetch origin master
git merge --no-edit origin/master
```

- **Local session:** put `GIT_AUTHOR_NAME=Claude GIT_AUTHOR_EMAIL=noreply@anthropic.com` in front of `git merge`, and add the step 4 `--author` to a commit that ends a conflict. `git merge` has no `--author` option, and without this `retro:collect` counts the merge as a human commit and flags the PR.
- **Already up to date:** the tree is unchanged, so an earlier passing review still covers it.
- **Merged cleanly:** run `npm install` if `package-lock.json` changed, then `npm run check`, then the reviewer, because the tree changed.
- **Conflicts:** keep the intent of both sides (in a table, both rows). For `package-lock.json`, resolve every `package.json` first, take `master`'s lockfile and run `npm install`; never edit it by hand. Then `git add` the files by name, `git commit --no-edit`, `npm run check` and the reviewer.
- **Can't resolve:** a conflict that needs a product decision, any conflict in `backend/db/` (its SQL loads into the live database), or a merge that fails because `master` changed `.claude/` (read-only to sandboxed commands). Run `git merge --abort`; if git says there is no merge to abort, `git reset -q` then `git restore .`. Then delete by name any untracked file the failed merge left (`git status --short`; the tree was clean before it), or the next merge stops on it. Then stop and ask the human to run `git merge origin/master` in the worktree from their own shell.

Step 11 (CI fixes) says to merge `master` and run the reviewer again before each push. Step 13 (`conflict-autofix-failed`) points to step 6's merge and conflict rules in place of its own `git merge` command.

## Acceptance criteria

- **AC-1:** Given a temp git repo where `origin/master` has a commit that `feature` lacks, and a passing review recorded for `feature`'s tree, when `review-gate` gets `git push origin feature`, then it exits 2 and stderr starts with `review-gate: denied: feature is behind origin/master` and names `git merge --no-edit origin/master`. Proof: `harness/hooks-review.test.js`
- **AC-2:** Given the same repo, when `feature` merges `origin/master`, then with only the record from before the merge the gate denies with `no passing in-session review`, and after a passing `review-record` run on the merged tree it allows `git push origin feature`. Proof: `harness/hooks-review.test.js`
- **AC-3:** Given a repo with no `origin/master` ref, when `review-gate` gets `git push origin feature`, then it exits 2 and names `origin/master`. Given a `feature` behind `origin/master`, then `git push origin --delete feature` exits 0. The existing `pre-push-review` cases still pass, with `origin/master` set to the shared test repo's first commit. Proof: `harness/hooks-review.test.js`
- **AC-4:** Given the docs, then `open-pr` step 6 has `git fetch origin master` and `git merge --no-edit origin/master` after the commit step and before the reviewer and the push; it names `GIT_AUTHOR_EMAIL=noreply@anthropic.com`, `package-lock.json`, `backend/db/` and `git merge --abort`; step 11 says to merge `master` again before pushing a fix; "Stop and report if" lists a merge that can't be resolved; and the `review-gate` rows in `AGENTS.md` and `.claude/rules/hooks.md` say it denies a branch behind the local `origin/master`. Proof: `harness/skills.test.js`
- **AC-5:** On the maintainer's machine, in a Portfolio Claude Code session with the hooks loaded, after `git fetch origin master`: (1) `git switch --no-track -c scratch/merge-master origin/master~1`, commit one new file, have Claude run the `reviewer`, then ask it to push without merging: denied with `is behind origin/master`. (2) Ask Claude to do `open-pr` steps 6 and 7 only: `git merge-base --is-ancestor origin/master HEAD` exits 0, `git log -1 --format=%ae` prints `noreply@anthropic.com`, a new review ran, and the push succeeds. (3) `git push origin --delete scratch/merge-master` is allowed. If `git diff --stat origin/master~1 origin/master -- .claude` prints anything, the sandbox blocks the merge: use a later day. Live procedure.

## Slices

| #   | ACs                          | What ships                                                                                                                                         | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `review-gate` denies a push behind `origin/master`, `open-pr` merges `master` before every review and push, docs and live check. | 300             |

## Open questions

- Should the agent resolve conflicts in `backend/db/`? Default: no, it stops for a human. That SQL loads into the live database.
- Should a missing `origin/master` deny? Default: yes, like every other git error in this hook. The message names the ref.
- Should the hook fetch, so that a stale ref can't pass? Default: no. `open-pr` fetches right before it merges, and the merge queue is the backstop.

## Decisions

- 2026-12-25: Drafted from the template's spec, with `master`, npm and the lockfile rule. New here: the merge commit's author in a local session.
- 2026-12-25: Approved by Sam, with the slice 1 plan and every default.
- 2026-12-25: Behaviour amended after the in-session review: a merge that fails on `.claude/` can leave new files behind, so the agent deletes them before the human merges. No criterion changed.

## Dependencies

- `pre-push-review` (`review-gate`, `review-record` and their tests), `skills` and `pr-hygiene` (`open-pr` steps), `agent-commits` (the commit author), `guardrails` (`.claude/` is read-only to sandboxed commands), `conflict-autofix` (step 13).

## Results

Live-procedure results, recorded after merge.
