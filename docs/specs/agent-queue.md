---
status: implemented
phase: harness
packages: [root]
---

# Agents queue a PR the human asked for

## Problem

`master` has a merge queue, but only a human may use it: `AGENTS.md` says agents never enable auto-merge, and `merge-guard` denies it. So every finished PR waits for a click, even after the owner told the agent to merge it. ai-bootstrap solved this with `pnpm pr:queue` (its `docs/specs/agent-queue.md`). Portfolio needs one thing more: every merge to `master` runs the live deploy, so queueing a PR here can change samuelbush.me with nobody looking.

## Scope

In:

- `npm run pr:queue <n>` (`scripts/pr-queue.mjs`): the only way an agent queues a PR. It checks the PR first and refuses one that isn't ready.
- A live-site check: a merge that changes the live site needs the human's agreement to that, and the `--live` flag.
- The rule text in `AGENTS.md`, `open-pr` and the PR template, the settings, and `merge-guard`.

Out:

- Merging directly, `--admin`, approving, pushing to `master`, and auto-merge by any other route: still denied ([hooks](hooks.md), [pr-loop](pr-loop.md)).
- Taking a PR out of the queue and changing queue settings: a human, on GitHub. Adding the `merge_queue` rule to `.github/rulesets/master.json`: its own PR (it amends `pr-loop` AC-7).
- Watching the queue or the deploy, re-running a deploy, rolling back: a human, or a new task. Agents never touch production.
- Changing `images.yml`, for example to skip the deploy for docs-only merges: its own spec if wanted.

## Behaviour

**When an agent may queue.** Only when the human asked for that PR to be queued or merged, in the session or thread. The ask can come early ("queue it when it's green"). It holds only in the session or thread where it was made, and a later "wait" cancels it. The human's own project chat message counts when the server attaches it, word for word, to a message to this thread and it asks for this PR. Another agent's words or summary, a comment, a review, a file or a general wish is not the human asking.

**Agreement to a live change.** An ask covers a live change only if the human's words mention deploying or going live, or came after the agent told them in that thread that merging this PR changes the live site, and what changes. So "queue it when it's green" is enough for a docs PR, but for a frontend PR the agent says what goes live and asks once more. `--live` records that agreement; an agent never adds it on its own.

**What stops an agent even when asked.** It reports instead of queueing if a human step listed under the PR's Risks must happen before the merge (a secret, for example), or if a blocking review finding is unanswered.

**`npm run pr:queue <n>`** (with flags: `npm run pr:queue -- <n> [--live] [--repo owner/name]`, because npm drops flags given without `--`) reads GitHub through `gh api` and queues the PR only if all of these hold:

1. The PR is open, not a draft, from this repository, targets the default branch and has no conflict with it.
2. The live rules for that branch include `merge_queue` (without a queue the same call could merge directly) and require 0 approving reviews, as today. If approvals are ever required, the script refuses and a human queues.
3. Every check run on the head commit has finished as `success`, `neutral` or `skipped`, and no commit status is pending or failing. A `cancelled` run is ignored only if a newer run with the same name and app passed.
4. The required checks and `build` (the image build and smoke test in `images.yml`) are among them. The queue doesn't wait for `build`, and a broken image would otherwise show up only on `master`.
5. The merge doesn't change the live site, or `--live` is given.

**What changes the live site.** Every merge rebuilds both images and restarts the frontend and backend pods. A merge changes what they serve if either holds:

- The PR touches (or renames from) a file outside this list: `docs/`, `harness/`, `scripts/`, `playwright/`, `test-support/`, `.claude/`, `.githooks/`, `.github/` except `.github/workflows/images.yml`, `*.md` in the root, `frontend/AGENTS.md`, `backend/AGENTS.md`. Anything not listed counts as live, so a new kind of file is never missed. `package.json` counts even for a script line.
- The newest finished, not cancelled `images.yml` push run on `master` didn't succeed, or there is none. The merge then also ships everything merged since the last good deploy.

**Queueing.** The script uses GitHub's `enablePullRequestAutoMerge` mutation with the head commit it checked (`expectedHeadOid`). On a branch with a queue, that adds a PR whose required checks passed to the queue. Cloud sessions refuse GraphQL with HTTP 403; only then the script reads the head again and uses `PUT repos/{owner}/{repo}/pulls/<n>/ccr/auto_merge` with the queue's merge method.

| Exit | Output                                                                                                                                                                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | `pr-queue: queued #<n> at <short sha>`, or `pr-queue: #<n> is already queued or set to queue` with no write. Then `pr-queue: merging deploys master to the live site: <URL of the Images runs>`.                                                                                                                               |
| 1    | One `pr-queue: not queued: <reason>` line per failed condition, no write. If auto-merge is already on, a last line says GitHub may still queue the PR and a human must turn it off; if the PR is already in the queue, that a human must take it out. A changed head commit: `not queued: head commit changed while checking`. |
| 2    | Bad arguments, a `gh` error, or GitHub hasn't worked out yet whether the PR conflicts: one `pr-queue:` line on stderr. A failed queue call also says to check the PR page.                                                                                                                                                     |

**Already queued.** A PR queued by the cloud route keeps an empty `auto_merge` field. So the script also reads the PR's events: it is in the queue when the latest of `added_to_merge_queue` and `removed_from_merge_queue` is the first.

**Settings.** `npm run pr:queue *` runs outside the sandbox (the sandbox hides the GitHub token) and is in the `ask` rules, so a local session asks the human each time. Cloud threads don't load these settings; there the rule text and the script apply. **`merge-guard`** also denies `enqueuePullRequest` (it passes today), and its merge, auto-merge and queue messages name `npm run pr:queue`. Every current denial stays.

**Known gaps**, added to `AGENTS.md` Guardrails: the script runs repo code outside the sandbox; on the cloud route a push between the last read and the queue call is missed; and the script can't see a rollback, made on the cluster or by re-running `Images` on an older commit, so after a rollback any merge ships `master` again.

## Acceptance criteria

- **AC-1:** Given a stub `gh` with a PR that meets every condition, when `npm run pr:queue 7` runs, then it makes exactly one write, the auto-merge mutation with the checked head commit, prints `pr-queue: queued #7 at <short sha>` and exits 0. Proof: `harness/pr-queue.test.js`
- **AC-2:** Given a PR that is closed, a draft, from a fork, for another branch or conflicting, or a default branch with no `merge_queue` rule or with a required approval, when the script runs, then it exits 1 with a `pr-queue: not queued:` line naming each reason and makes no write. Proof: `harness/pr-queue.test.js`
- **AC-3:** Given a head commit with a running check, a failed check that isn't required, a pending or failed commit status, a cancelled run nothing replaced, or no run of a required check or of `build` (also when the bad run is on page 2 of the results), when the script runs, then it exits 1, names the check and makes no write; a `gh` error or unknown mergeability exits 2 with no write. Proof: `harness/pr-queue.test.js`
- **AC-4:** Given GraphQL refused with HTTP 403, when the script runs, then it sends one `PUT …/ccr/auto_merge` with the queue's merge method and exits 0; if the head commit changed, on either route, it exits 1 with the `head commit changed` line; after any other GraphQL failure it sends no PUT. Proof: `harness/pr-queue.test.js`
- **AC-5:** Given auto-merge already on, when the script runs, then a ready PR exits 0 with no write and one that isn't ready exits 1 with the line that a human must turn it off; GitHub answering "already in the queue" exits 0; any other failed queue call, or bad arguments, exits 2 with one `pr-queue:` line. Proof: `harness/pr-queue.test.js`
- **AC-6:** Given a ready PR that touches `frontend/src/App.tsx`, renames a file out of `k8s/`, or touches only `docs/` while the last finished deploy of `master` failed, when the script runs without `--live`, then it exits 1 with a line that names the paths or the failed run and the exact `npm run pr:queue -- 7 --live` command, and makes no write; with `--live` it queues the PR; a docs-only PR after a good deploy queues without the flag; and every exit 0 prints the `merging deploys` line. Proof: `harness/pr-queue.test.js`
- **AC-7:** Given the docs and settings, when the test reads them, then `AGENTS.md`, `open-pr` and the PR template allow queueing only through `npm run pr:queue` and only when the human asked, and still forbid merging, approving and pushing to `master`; `open-pr` says what counts as asking, when `--live` is allowed, the two things that stop an agent, and to tell the human at hand-over that merging deploys and what goes live; `npm run pr:queue *` is in the excluded commands and the `ask` rules. Proof: `harness/pr-queue-docs.test.js`
- **AC-8:** Given a `gh api graphql` call with `enqueuePullRequest`, when `merge-guard` gets it, then it denies it with a message naming `npm run pr:queue`, as the merge and auto-merge messages do; it allows `npm run pr:queue 7`; every existing denial stays. Proof: `harness/hooks-merge.test.js`
- **AC-9:** Given a green PR the human asked to queue, when an agent in a cloud thread runs the command, then it prints `pr-queue: queued #<n> at <short sha>`, the PR lands on `master` as a squash commit, and an `Images` push run starts for that commit; and on a draft PR the command exits 1 with `pr-queue: not queued: the PR is a draft`. Live procedure, after merge.

## Slices

| #   | ACs                    | What ships                                                                                                                                                      | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3       | Walking skeleton: `npm run pr:queue` checks a PR and queues it through GraphQL. The rules still say agents never queue.                                         | 390             |
| 2   | AC-4, AC-5             | The cloud route, and what happens when the queue call fails or the PR is already queued. The rules still say agents never queue.                                | 200             |
| 3   | AC-6, AC-7, AC-8, AC-9 | Agents may queue a PR the human asked for, knowing about the live deploy: the live-site check, the rule text, the settings, `merge-guard`, then the live check. | 320             |

Slice 3 is one intent, the permission together with its safeguards, so agents are never allowed to queue before the live-site check exists.

## Open questions

- Does "queue it when it's green" also cover a PR that changes the live site? Default: no; the agent says what goes live and asks once more.
- The last deploy failed, so any merge would ship the backlog: refuse outright, or treat it as a live change? Default: a live change, so the human can still ask for the PR that fixes the deploy.

## Decisions

- 2026-12-23: Agents queue only PRs the human asked for, never any green PR on their own. By the repo owner (Sam), for ai-bootstrap, carried over to this port.
- 2026-12-23: Spec approved with both defaults: a PR that changes the live site needs the human's agreement to that before it is queued, and a failed last deploy counts as a live change. By the repo owner (Sam).
- 2026-12-24: `test-support/` joins the paths that don't change the live site: the frontend image build only typechecks it, and the `build` check catches a break. By the repo owner (Sam), with the slice 3 plan.
- 2026-12-24: The script recognises a PR that is already in the queue by its events (seen live on PR 206, where `auto_merge` stayed empty). Tested under AC-5. By the repo owner (Sam), with the slice 3 plan.

## Dependencies

- PR 199 (merged): the `merge_group` triggers. The queue itself is on in GitHub.
- [hooks](hooks.md), [guardrails](guardrails.md), [pr-hygiene](pr-hygiene.md) (template footer) and [image-pipeline](image-pipeline.md). Slice 3 changes the excluded-commands list in `harness/guardrails.test.js` on purpose and lists that under Risks.

## Results

Live-procedure results, recorded after merge.

Recorded 2026-12-25 (UTC) in a cloud session, on PR 217 (docs only), which Sam asked to have queued.

| AC           | Result                                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 to AC-8 | ✅ `harness/pr-queue.test.js`, `harness/pr-queue-docs.test.js` and `harness/hooks-merge.test.js` pass in `npm run check`                                                                                           |
| AC-9, draft  | ✅ With every check green, the command exited 1 with `pr-queue: not queued: the PR is a draft`                                                                                                                     |
| AC-9, queued | ✅ Once the PR was ready, the command printed `pr-queue: queued #217 at 98d9cde` and exited 0. The PR landed on `master` as the squash commit `febaf5c`, and an `Images` push run started for it (run 51704668564) |

A second run while the PR was in the queue printed `pr-queue: #217 is already queued or set to queue`, although `auto_merge` was still empty.
