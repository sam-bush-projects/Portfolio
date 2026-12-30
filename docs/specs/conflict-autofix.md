---
status: implemented
phase: harness
packages: [root]
---

# Fix open PRs' merge conflicts when master moves

## Problem

When one PR merges, other open PRs that touched the same lines start to conflict with `master`, most often in the spec index and `AGENTS.md`. The owner then has to ask Claude, PR by PR, to merge `master` again. ai-bootstrap fixes this in CI (its `docs/specs/conflict-autofix.md`, tested live on 2026-12-23): each merge starts a workflow in which Claude merges `main` into the PRs that now conflict. That workflow can't be copied as it is. It pushes unsigned commits, and `master` here requires signed ones, which GitHub also checks on a PR's own commits. A "fixed" PR could then no longer merge.

## Scope

In:

- `.github/workflows/conflict-autofix.yml`: after each merge, finds the open PRs that conflict with `master`, has Claude resolve each one, and pushes a **signed** merge commit. If Claude can't, it labels the PR and comments.
- `scripts/conflict-autofix.mjs` (finds the PRs) and `scripts/push-merge.sh` (checks and pushes the result).
- A spec index that rarely conflicts: rows in slug order, not padded.
- `retro:collect` counts the workflow's commits as agent commits.

Out:

- Merging a PR, or any push to `master`. This only updates PR branches, so it never deploys.
- PRs from forks: their content is untrusted. Dependabot's PRs: Dependabot rebases its own.
- Rebasing: it needs a force-push.
- Running `npm` or repo code in the fix job. The PR's own CI checks the result.
- Warning about conflicts between two open PRs (`cross-pr-conflicts`), and merging `master` before each push (`merge-main-before-push`): separate ports. Neither is needed here.

## Behaviour

**Trigger.** `workflow_run` of `Check` (`requested`, branch `master`), only when that run's event is `push`, so a PR's own run and the Sunday schedule start nothing. Also `workflow_dispatch` with an optional `pr` number. The action rejects a plain `push` trigger. One run at a time, never cancelled halfway.

**Job `find`** (read-only, 5 minutes) checks out `master`, fetches every open PR head as `refs/remotes/origin/pr/<n>`, and runs `node scripts/conflict-autofix.mjs --list [--only <n>]` with GitHub's list of open PRs on stdin. Without the `CLAUDE_CODE_OAUTH_TOKEN` secret it writes a notice to the job summary, lists nothing and stays green. The script:

- simulates each merge with `git merge-tree --write-tree` (git 2.38 or later) and changes no file or ref;
- prints `[{"number", "branch", "files"}]`, oldest PR first, at most 5; stderr says how many are left for the next run;
- skips, with a reason on stderr: forks, Dependabot, drafts, PRs with auto-merge on, PRs labelled `conflict-autofix-failed` or `no-conflict-autofix`, and branch names outside `A-Za-z0-9._/-` or starting with `refs/`. `--only <n>` skips every other PR and allows a draft;
- exits 2 with one `conflict-autofix:` line on stderr and nothing on stdout for bad input, a missing ref or an old git.

**Job `fix`** (one PR at a time, 15 minutes):

1. Checks out the PR branch without saved credentials and runs `git merge --no-commit --no-ff origin/master`. If that is clean, it stops.
2. Copies `push-merge.sh` from `origin/master` to the runner's temp folder, so a PR can't change it.
3. Runs `anthropics/claude-code-action@v1` as the Claude GitHub App (no `github_token`, so its push starts the PR's CI). Claude edits the conflicted files, stages them and runs the copied script. It can run nothing else that writes: no `git commit`, `git push`, `npm`, `npx` or `node`. The PR's own `.claude/` and `.mcp.json` don't load. Limit: 20 turns.
4. Claude keeps both sides' intent and each file's final newline. If a conflict needs a product decision, or is in `package-lock.json` or a file that isn't text, it changes nothing and stops.
5. The last step checks that the PR branch now contains the merged `master` commit. If not, it adds the `conflict-autofix-failed` label and one `<!-- conflict-autofix -->` comment that names the files. If the Claude step broke for a reason that isn't the PR's (token, quota, outage), the job fails without a label, so the next merge tries again. Either way the log shows Claude's last message and the actions the permission rules denied.

**`push-merge.sh`** refuses, with one `push-merge:` line and exit 1, if a file is still unmerged, a conflict marker is left, or a file changed that had no conflict. Otherwise it uploads the merged files under a temporary ref and creates the merge commit through GitHub's API, which signs commits an app makes. It moves the PR branch only if GitHub reports the commit as verified and the move is a fast-forward, and always deletes the temporary ref.

**After a label,** `open-pr` says to merge `origin/master` by hand, review, push, and then remove the label. Until then the workflow skips the PR.

**Spec index.** Rows are in slug order, one unpadded line each, under `<!-- prettier-ignore -->`. `npm run check` fails otherwise.

## Acceptance criteria

- **AC-1:** Given a temp git repo where PR 1 conflicts with `origin/master`, PR 2 doesn't, and PRs 3 to 8 conflict but are a draft, labelled `conflict-autofix-failed`, from a fork, by Dependabot, with auto-merge on, and with an unsafe branch name, when `--list` runs, then stdout has only PR 1 with its files, stderr has a reason for each of 3 to 8, it exits 0, and no file or ref changed. With `--only 3` it lists PR 3. Proof: `harness/conflict-autofix.test.js`
- **AC-2:** Given 7 conflicting PRs, when `--list` runs, then it lists the 5 oldest and stderr says 2 are left; given bad JSON, a missing ref, a wrong argument or git older than 2.38, it exits 2 with one `conflict-autofix:` line on stderr and empty stdout. Proof: `harness/conflict-autofix.test.js`
- **AC-3:** Given `conflict-autofix.yml`, when the test reads it, then its triggers, `if:` and concurrency are as in Trigger, job `find` has only `contents: read` and `pull-requests: read`, checks out the default branch with full history and runs the script; and when its list step runs without the secret, it exits 0 with a notice and no list. Proof: `harness/conflict-autofix-workflow.test.js`
- **AC-4:** Given a resolved merge and a stub GitHub API that answers `verified: true`, when `push-merge.sh` runs, then the commit it creates has the staged tree and exactly two parents (the PR head, then `master`), sets no author or committer, the PR branch is updated without force, the temporary ref is gone, and it exits 0. Proof: `harness/conflict-autofix.test.js`
- **AC-5:** Given an unmerged file, a leftover conflict marker, a changed file that had no conflict, an answer of `verified: false`, or a refused update, when `push-merge.sh` runs, then it exits 1 with one `push-merge:` line naming the reason, the PR branch hasn't moved, and no temporary ref is left. Proof: `harness/conflict-autofix.test.js`
- **AC-6:** Given job `fix`, when the test reads it, then it takes one PR at a time with a 15-minute timeout, copies `push-merge.sh` from `origin/master`, passes no `github_token`, loads user settings only, has `--max-turns 20`, allows exactly `Read`, `Edit`, `Grep`, `Glob`, `git status`, `git diff`, `git log`, `git show`, `git add` and the copied script, and no shell step contains a branch name, file name or input directly. Proof: `harness/conflict-autofix-workflow.test.js`
- **AC-7:** Given the last step of `fix`, when it runs against a stub `gh`, then a branch that contains `master` gets no label; one that doesn't gets the label and one comment, which a second run edits instead of adding another; running out of turns or time also labels; a broken Claude step exits non-zero and labels nothing. Proof: `harness/conflict-autofix-workflow.test.js`
- **AC-8:** Given a merged PR with an agent commit followed by a commit from `claude[bot]`, when `retro:collect` runs, then both count as agent commits and the PR isn't flagged for a human commit. Proof: `harness/conflict-autofix.test.js`
- **AC-9:** Given the docs, when the test reads them, then `AGENTS.md` describes the workflow, says that it never touches forks or `master`, and has Limits rows for 20 turns, 15 minutes and 5 PRs per run that match the files; every human step below is in `AGENTS.md`, or in `docs/setup.md` once that exists; and `open-pr` removes the label after the push. Proof: `harness/conflict-autofix-workflow.test.js`
- **AC-10:** Given slice 3 is merged and the human steps are done, when scratch PR A merges and scratch PR B conflicts with it in a text file and scratch PR C in a binary file, then one run finishes green; B gets a merge commit by `claude[bot]` that GitHub shows as Verified, its CI starts, and GitHub allows B into the merge queue; C gets the label and one comment and no push; and the next merge skips C. Scratch files go under `docs/` and are removed after. Live procedure, after merge.
- **AC-11:** Given the spec index, when `npm run check` runs, then the real file passes, and a copy with two rows swapped, or with a padded row, fails with a message naming the row. Proof: `harness/specs.test.js`
- **AC-12:** Given two branches that each add an index row in slug order, not next to each other, when git merges them, then there is no conflict; and the README Workflow and `write-spec` say "in slug order". Proof: `harness/specs.test.js`

## Slices

| #   | ACs                     | What ships                                                                                                                    | Est. core lines |
| --- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3        | Walking skeleton: each merge starts the workflow, which lists the PRs that now conflict in its summary. Nothing is changed.   | 380             |
| 2   | AC-4, AC-5, AC-6        | Claude resolves each listed PR and pushes a signed merge commit.                                                              | 350             |
| 3   | AC-7, AC-8, AC-9, AC-10 | The label and comment when Claude can't, the retro count, the docs and the live test. The owner turns it on after this slice. | 300             |
| 4   | AC-11, AC-12            | A spec index that rarely conflicts, checked by `npm run check`.                                                               | 130             |

The secret stays unset until slice 3 is merged, so slices 1 and 2 do nothing on their own. Slice 4 is independent and can be built at any time.

## Open questions

- How does the merge commit get signed? Default: through GitHub's API as the Claude app, with no new secret. The other way is an SSH signing key on the owner's account, stored as a repository secret. It is simpler to build, but the commits would show as the owner's, and anyone who got the key could sign as them.
- Fix PRs that have auto-merge on? Default: no. The pushed fix could merge and deploy to samuelbush.me before anyone read it.
- Fix drafts? Default: no, an agent is usually mid-fix. A manual run with `pr` does fix one.
- Which credential pays for it? Default: `CLAUDE_CODE_OAUTH_TOKEN`, on the owner's subscription, as in ai-bootstrap. The repository also had an `ANTHROPIC_API_KEY` on 2026-12-11, billed per use; it isn't used here.

## Decisions

- 2026-12-24: Spec approved with every default, by the repo owner (Sam): merge commits are signed through GitHub's API as the Claude app (no SSH key), PRs with auto-merge on and drafts are skipped, and `CLAUDE_CODE_OAUTH_TOKEN` pays for it.
- 2026-12-24 (slice 2, approved by Sam with the plan): `push-merge.sh` itself also refuses a conflict in `package-lock.json` or a binary file, because git leaves no markers in a binary file and staging it would drop one side. The list skips a PR with no history in common with `master` instead of stopping, and says when the `--only` PR isn't in it.
- 2026-12-24 (slice 2, from the review, not part of the approved plan): `push-merge.sh` also refuses a conflicted path that only one side still has, such as an edit or a rename against a deletion. Claude can't stage a deletion, so its only resolution would bring the file back.
- 2026-12-24 (slice 3, approved by Sam with the plan): `push-merge.sh` saves its last refusal next to itself. If GitHub refused to upload, create, sign or move to the commit, the job fails with that reason and labels nothing, because the PR isn't at fault. The job token gets `pull-requests: write` for the label and comment.
- 2026-12-24 (slice 3, from the review, not part of the approved plan): `push-merge.sh` also refuses a workflow file that both sides changed. The Claude app can't push new workflow content, so GitHub would refuse it on every merge and the PR would never get its label.
- 2026-12-24 (slice 4, approved by Sam with the plan): the index check also fails without the `<!-- prettier-ignore -->` line or with a padded header, because Prettier would otherwise pad every row again.
- 2026-12-25 (from the live test): when a PR isn't fixed, the last step of `fix` prints Claude's last message and the actions the permission rules denied. The action hides both, so the cause couldn't be found. Not part of the approved plan; Sam sees it in the PR.
- 2026-12-25 (from the live test): the prompt says to change files only with the `Edit` tool. Claude rewrote a short file with a shell redirect, then with `Write`. AC-6 allows neither, so it gave up and the PR was labelled. The permissions stay as they are.
- 2026-12-24 (slice 3, from the review, not part of the approved plan): `retro:collect` doesn't count the workflow's own `<!-- conflict-autofix -->` comment as a review round, although `github-actions[bot]` writes both.
- 2026-12-30 (template PR 147): the prompt also tells Claude to keep each file's final newline. A merge in job-alerts dropped one, and Claude can't run Prettier here, so the PR's `check` would go red. No criterion changes. Sam agreed to the rule for the template on 2026-12-30.

## Dependencies

- [pr-loop](pr-loop.md) (the ruleset with `required_signatures`, and the `ai-review` pattern), [learning-loop](learning-loop.md) (`retro:collect`), [skills](skills.md) (`open-pr`).
- Slice 3 puts its human steps in `docs/setup.md` if `setup-check` slice 2 has merged by then.

## Human steps

After slice 3 merges, before AC-10:

1. Secret: run `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo sam-bush-projects/Portfolio` and paste the token. Verify: `gh secret list --repo sam-bush-projects/Portfolio` names it.
2. Claude GitHub App: check that `Portfolio` is included in the `sam-bush-projects` installation at https://github.com/apps/claude. Verify: the installation page lists it.
3. Labels: `gh label create conflict-autofix-failed --repo sam-bush-projects/Portfolio` and `gh label create no-conflict-autofix --repo sam-bush-projects/Portfolio`. Verify: `gh label list --repo sam-bush-projects/Portfolio` shows both.

To turn it off: `gh workflow disable conflict-autofix.yml --repo sam-bush-projects/Portfolio`. To skip one PR: add the `no-conflict-autofix` label.

## Results

Live-procedure results, recorded after merge.

- **AC-10, 2026-12-25: passed**, with scratch PRs #221 (A), #222 (B) and #223 (C). It took two fixes, so B and C passed in different runs.
  - [Run 51849565583](https://github.com/sam-bush-projects/Portfolio/actions/runs/51849565583), green: C got the label and one comment, and no push. B was labelled instead of fixed. #242 made the log show why, and #243 fixed it (see Decisions).
  - [Run 51853685860](https://github.com/sam-bush-projects/Portfolio/actions/runs/51853685860), green, after #243 merged: B got merge commit `d5a2925e` by `claude[bot]`, which GitHub shows as Verified, with both lines kept. Its CI started and passed, and it merged through the queue.
  - [Run 51854489576](https://github.com/sam-bush-projects/Portfolio/actions/runs/51854489576), after B merged: `PR 223 skipped: labelled conflict-autofix-failed`.
  - Earlier runs, with a token that didn't work: the job failed and labelled nothing, as AC-7 says.
