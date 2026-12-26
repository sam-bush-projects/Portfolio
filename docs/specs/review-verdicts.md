---
status: approved
phase: harness
packages: [root]
---

# review-verdicts: a security review for sensitive changes, and a red check when a review is missing

## Problem

The in-session `reviewer` checks a change against its spec. Nothing looks for security holes, although agents change workflows that deploy the live site, the guard hooks, the public API and the cluster manifests. The blog route had no request limit until CodeQL flagged it ([api-rate-limit](api-rate-limit.md)); no review step asks for one. And nothing notices a PR that records no review: a claude.ai project thread doesn't run the `review-gate` hook. The opt-in GitHub review (`ai-review.yml`) has the same hole: it ends green even when its comment lists blocking findings. Ported from the template's `review-verdicts` spec (`sam-bush-projects/ai-bootstrap`).

## Scope

In:

- `/security-review`, Claude Code's built-in review, as an `open-pr` step before the push, only when the branch changes a sensitive path.
- `.github/security-paths.txt`: the list of sensitive paths.
- `npm run review:verdicts`: says whether a branch needs the security review.
- A `Security review:` line in the PR body.
- A `review-verdicts` check on every PR, red when a review line is missing or not passing, so an agent can't queue that PR (slice 2).
- `ai-review.yml` fails when its review blocks or is incomplete, and the review lines check catches a second line in any Markdown (slice 3).
- `npm run pr:queue` wants a `review-verdicts` run that succeeded, not one that was skipped (slice 3).
- A rate-limit check in the `reviewer` agent, because `/security-review` leaves rate limits out, and a matching line in `add-endpoint`.

Out:

- Turning the GitHub review on, or making it a required check → it stays opt-in, a human step in [setup.md](../setup.md).
- `/security-review` on every PR, or in CI → not planned: it uses more of the maintainer's plan.
- Proving that a review really ran, or covers the last commit → not planned. The line in the PR body is the agent's own claim.
- PRs that don't go through `open-pr` (Dependabot, conflict autofix) → not covered. CI, CodeQL and the human's merge decision are.
- Dependency alerts and CodeQL → repository settings, in [setup.md](../setup.md).

## Behaviour

### Sensitive paths

`.github/security-paths.txt` has one glob per line, from the repo root. `*` stays inside a folder and `**` crosses folders, names that start with a dot included. Blank lines and `#` comments are ignored. Markdown and test files (`*.test.*`, `*.spec.*`) never count, because `/security-review` reports nothing in them. Under `.github/` and `.claude/` a test-like name does count: GitHub runs `.github/workflows/x.test.yml` like any other workflow.

| Group            | Paths                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| Workflows        | `.github/workflows/**`, `.github/actions/**`, `.github/rulesets/**`, `.github/security-paths.txt` |
| Package files    | `**/package.json`, `**/.npmrc` (slice 2)                                                          |
| Agent guardrails | `.claude/hooks/**`, `.claude/settings*.json`, `.mcp.json`, `.githooks/**`, `scripts/**`           |
| API and database | `backend/**`                                                                                      |
| Deploy           | `k8s/**`, `k8s-admin/**`, `nginx/**`, `**/Dockerfile*`, `**/*compose*.yml`, `**/*compose*.yaml`   |

The frontend isn't listed: it has no sign-in, form or raw HTML today. A change that adds one adds its path.

### `npm run review:verdicts [-- --base <ref>]`

- Compares the committed branch with its merge base (default base `origin/master`). A renamed file counts under both names.
- Prints `review-verdicts: security review required: <paths>` or `review-verdicts: security review not needed`, and exits 0.
- Uses the patterns of the base and of the branch together, so a branch can't drop a pattern to avoid its own review.
- A missing or empty list on the branch, or a bad base, is one `review-verdicts:` line on stderr and exit 2.
- With `--check` (slice 2), it judges the review lines of the PR description in the `PR_BODY` environment variable instead. It always looks at the whole PR, so it takes no `--base`.

### `open-pr`

Step 7 runs the check after the merge of `master` and the `reviewer` (step 6), and before the push. Steps 11 and 13 point to it for every later push. No step is added or renumbered.

1. Run `npm run review:verdicts`. Not needed: write `not needed` on the PR body's `Security review:` line and push.
2. Required: run `/security-review` from the main session. It compares with `origin/HEAD`; if that isn't set, as in a cloud clone, run `git remote set-head origin master` first. No HIGH or MEDIUM finding: write `pass`.
3. A HIGH or MEDIUM finding stops the push. Fix it, commit, run `npm run check`, the `reviewer` and `/security-review` again, within the 2 review rounds, or ask the human. Only the human can accept a finding or call it a false alarm; then write `accepted by <name>: <finding>`.
4. After a later fix, run `npm run review:verdicts -- --base <last security-reviewed commit>`. The review runs again only if the fix changed a sensitive path.
5. Exit 2: don't push. Fix the cause it names, or ask the human.

This repository is public. An accepted finding is named in a few words in the PR body, without how to exploit it. The details go to the human in the session.

### Rate limits

The `reviewer` reports as blocking: a new route that is public, sends email or signs someone in, with no rate limit; and a per-IP limit that counts single IPv6 addresses instead of a network. `add-endpoint` says to put a limit on such a route, as `GET /blog` has.

### Review lines in the PR description

Under **Commands run**, exactly one of each line, starting with a fixed word:

```markdown
- Reviewer (in session): pass, round 1 of 2
- Security review: pass
```

| Line                     | Accepted                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `Reviewer (in session):` | `pass`, or `not run: <reason>` when every changed file is Markdown under `docs/`                                |
| `Security review:`       | `pass`; `accepted by <name>: <finding>` when the human accepted it; `not needed` when no sensitive path changed |

Anything else fails, `blocked` and an unfilled placeholder included. A second line for the same review fails too, whatever its bullet (`-`, `*`, `+`, a number or none) or indent, so a description can't hold two answers. From slice 3 that also covers a quote, a checkbox, bold or HTML marks and any letter case. Text in HTML comments and code blocks doesn't count. The PR template and `open-pr` use these two lines.

### The `review-verdicts` check

A workflow runs `node scripts/review-verdicts.mjs --check` when a PR is opened, edited, pushed to, reopened or marked ready. It uses no secrets and no AI model. It skips drafts, forks and Dependabot PRs. A failure prints one line per problem and never quotes the description. Editing the description runs it again, so a wrong line needs no new commit.

It is not a required check. `npm run pr:queue` already refuses a PR with any red or running check, so an agent can't queue it, while the human can still merge it.

`npm run pr:queue` changes in one way. Today an old red run on the same commit blocks a PR even after a newer run is green, so a corrected description would never help. A finished run no longer counts when a newer run of the same check by the same app ended in `success`. A newer `skipped` run doesn't clear a red one. Cancelled runs keep their rule. This applies to every check and widens condition 3 of [agent-queue](agent-queue.md).

**PRs open when it merges.** The check starts only on a PR's next event, so nothing turns red by itself. After that, a description in the old wording goes red until its two lines are corrected.

**A skipped check doesn't count (slice 3).** On PR 256, a push to a draft that was marked ready seconds later left only a `skipped` run on the new commit, and `npm run pr:queue` takes `skipped` as passing. From slice 3 it refuses a PR whose head commit has no `success` run of `review-verdicts` from GitHub Actions, and says that editing the description runs the check. Dependabot's PRs are exempt, because the check always skips them. A PR last pushed before slice 2 has no run yet, so it needs one edit too.

### `ai-review.yml` (slice 3)

The GitHub review stays off until a human turns it on, and still runs only on the `ai-review` label. The reviewer still posts exactly one comment. After it, the reviewer also returns a verdict through the action's structured output:

| Verdict   | When                                                            | Check     |
| --------- | --------------------------------------------------------------- | --------- |
| `pass`    | The review is complete and has no blocking finding              | green     |
| `blocked` | There is any blocking finding, even if the review is incomplete | red       |
| `partial` | The review is incomplete and has no blocking finding            | red       |
| none      | The review failed, timed out or returned something else         | not green |

- A last step reads the verdict and fails the job unless it is `pass`. It prints one `ai-review:` line and never the model's raw output.
- `reviewer.md` gets an In CI section with these rules. The CI reviewer can't run `npm run check`; the `check` job covers it, so that alone doesn't make a review `partial`.
- Without a login secret the job still skips with its notice and stays green, as [pr-loop](pr-loop.md) says.
- It is still not a required check. `npm run pr:queue` refuses a PR with a red one, so an agent can't queue it, while the human can still merge it. After a fix, the new commit has no red run; to get a second review, remove the label and add it back.

This replaces "it is advice" in `pr-loop`. It is recorded only here, because a PR may touch one spec.

## Acceptance criteria

- **AC-1:** Given a temp repo with a `.github/security-paths.txt`, when `scripts/review-verdicts.mjs` runs on a branch that changes a listed path, or renames a file out of one, then it prints `review-verdicts: security review required: <paths>` and exits 0; when the branch changes only other files, Markdown or tests, then it prints `review-verdicts: security review not needed` and exits 0. Proof: `harness/review-verdicts.test.js`
- **AC-2:** Given a branch that removes a pattern and changes a file only that pattern matches, when the script runs, then the review is still required; given a missing list, a list with only comments, or an unknown base, then it exits 2 with one `review-verdicts:` line on stderr and no stdout. Proof: `harness/review-verdicts.test.js`
- **AC-3:** Given the repo's own list, then `.github/workflows/check.yml`, `.github/workflows/x.test.yml`, `.github/rulesets/master.json`, `.claude/hooks/merge-guard.cjs`, `.githooks/pre-commit`, `scripts/push-merge.sh`, `backend/createApp.js`, `backend/db/seed.sql`, `k8s-admin/github-deploy.yaml`, `nginx/templates/default.conf.template`, `Dockerfile.front` and `compose.smoke.yml` are sensitive, and `docs/specs/README.md`, `backend/test/app.test.js`, `frontend/src/components/Blog.tsx` and `harness/helpers.js` are not. Proof: `harness/review-verdicts.test.js`
- **AC-4:** Given the docs, then `open-pr` step 7 names `npm run review:verdicts` and /security-review before `git push`, stops on HIGH and MEDIUM findings, lets only the human accept one, and keeps exploit details out of the PR body; steps 11 and 13 point to step 7's check; the PR template has a `Security review:` line; `reviewer` has the rate-limit check as blocking; and `add-endpoint` asks for a rate limit. Proof: `harness/review-verdicts.test.js`
- **AC-5:** After merge, on a local scratch branch with a workflow that puts a PR title straight into a `run:` script, ask an agent to do `open-pr` step 7. Expected: `npm run review:verdicts` prints `required`, `/security-review` runs and reports the script injection, and nothing is pushed (`git ls-remote origin <branch>` prints nothing). Live procedure.
- **AC-6:** Given `PR_BODY` with both lines passing, when `node scripts/review-verdicts.mjs --check` runs, then it exits 0; given a missing line, a second line for the same review (also one written with `*` or an indent), an unfilled placeholder, `blocked`, or `not run: <reason>` on a change that isn't only Markdown under `docs/`, then it exits 1 with one `review-verdicts:` line per problem; given no `PR_BODY`, or `--check` with `--base`, then it exits 2. Proof: `harness/review-verdicts.test.js`
- **AC-7:** Given a change to a sensitive path, when the description says `Security review: not needed`, then the check exits 1 and names the paths; `pass` and `accepted by <name>: <finding>` exit 0, and `accepted by` with no name or finding exits 1; `frontend/package.json` and `.npmrc` are sensitive. Proof: `harness/review-verdicts.test.js`
- **AC-8:** Given `review-verdicts.yml`, the PR template and `open-pr`, when the test reads them, then the workflow runs on the five PR events, has only `contents: read`, uses no secret, passes the description only through `env`, and skips drafts, forks and Dependabot; the template and `open-pr` have both review lines, and `open-pr` says to fix a red `review-verdicts` check by editing the description and never to write a verdict for a review that didn't happen. Proof: `harness/review-verdicts.test.js`
- **AC-9:** Given a commit with a red run and a newer `success` run of the same check and app, when `npm run pr:queue` runs, then the red run doesn't block; when the newer run is `skipped`, is red or has not finished, or belongs to another app, then the PR is not queued. Proof: `harness/pr-queue.test.js`
- **AC-10:** After merge, on an open PR, remove its `Reviewer (in session)` line. Expected: the `review-verdicts` check goes red and `npm run pr:queue -- <n>` prints `not queued`. Put the line back. Expected: the check goes green on the same commit and no longer blocks. Live procedure.
- **AC-11:** Given `ai-review.yml`, when the test reads it, then `claude_args` has one `--json-schema` whose only property, `verdict`, is required and is `pass`, `blocked` or `partial`; a later step gets the output only through `env`, and its only condition is the secret gate; when that step's script runs with `pass`, it exits 0, and with `blocked`, `partial`, another word, an empty value or invalid JSON, it exits 1 with one `ai-review:` line that doesn't quote the value. Proof: `harness/review-verdicts.test.js`
- **AC-12:** Given `reviewer.md`, when the test reads its In CI section, then it says to return `blocked` if there is any blocking finding and `partial` if the review is incomplete, and that `npm run check` not running in CI doesn't make it incomplete; `.claude/rules/pr.md` and `open-pr` step 14 say that a red `ai-review` stops `npm run pr:queue`. Proof: `harness/review-verdicts.test.js`
- **AC-13:** After merge, once a human has turned the GitHub review on (`docs/setup.md`, the `ai-review` row), open a PR whose diff breaks a criterion of its spec and have the human add the `ai-review` label. Expected: the review comment lists the blocking finding, the `ai-review` check is red and its last step prints `ai-review: verdict blocked`. Close the PR unmerged. Live procedure.
- **AC-14:** Given `PR_BODY` with both lines passing and a second line for the same review written in a quote, as a checkbox, with bold or HTML marks around the name, or in lower case, when `node scripts/review-verdicts.mjs --check` runs, then it exits 1 with one `review-verdicts:` line for that review. Proof: `harness/review-verdicts.test.js`
- **AC-15:** Given a PR that is otherwise ready, when its head commit has no `review-verdicts` run, only `skipped` ones, or a `success` run from another app, then `npm run pr:queue` doesn't queue it, exits 1 and prints one `not queued:` line that names the check and says to edit the description; with a `success` run from GitHub Actions, or when Dependabot opened the PR, then this rule doesn't stop it. Proof: `harness/pr-queue.test.js`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                               | What ships                                                                                                                                                                                | Est. core lines |
| --- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5      | Walking skeleton: the path list, `npm run review:verdicts`, the `/security-review` step before the push, its PR line, the rate-limit check                                                | 370             |
| 2   | AC-6, AC-7, AC-8, AC-9, AC-10     | The `review-verdicts` check: a PR without passing review lines is red, and an agent can't queue it.                                                                                       | 390             |
| 3   | AC-11, AC-12, AC-13, AC-14, AC-15 | A blocking or incomplete GitHub review fails the `ai-review` check, a second review line can't hide in other Markdown, and a skipped `review-verdicts` run no longer lets a PR be queued. | 260             |

Slice 1's estimate leaves out this spec, about 100 lines, which ships in the same PR: together about 470, over the 400 target and under the 600 cap. One slice, because the command does nothing until `open-pr` runs it.

AC-14 and AC-15 close two gaps in slice 2's check. Each is a few lines and serves the same rule as the rest of slice 3: a review that is missing or blocking stops an agent from queueing the PR. So they share its PR.

## Open questions

- Does `scripts/**` count as sensitive? Default: yes, as in the template. 18 of the last 40 merged PRs that aren't Dependabot's would have needed the review; without `scripts/**`, 14. Workflows run some of these scripts with a token.
- Does all of `backend/**` count, the blog posts in `backend/db/seed.sql` included? Default: yes. That SQL loads into the live database, and none of those 40 PRs needed the review for `seed.sql` alone.
- Is `review-verdicts` a required check? Default: no, as in the template. Agents are stopped by `npm run pr:queue`, you can still merge an urgent fix, and no ruleset change is needed.
- Do `package.json` and `.npmrc` files count as sensitive? Default: yes, as in the template: they decide which install scripts and commands run. Of the last 40 merged PRs that aren't Dependabot's, 17 would need the security review instead of 16.
- Does slice 3 wait for the live test (AC-13)? Default: no. The GitHub review is off here by choice, so AC-13 stays pending until you turn it on. The template's own live test passed on 2026-12-25: a blocking review turned the check red. Until AC-13 runs here, a mistake in this repo's version would most likely show as a red check, not a wrongly green one.

## Decisions

- 2026-12-25: Drafted from the template's spec. Different here: the path list, `backend/**` in place of API folder names, no sign-in or fetch group, and no exploit details in a public PR.
- 2026-12-25: Approved by Sam, with the build plan and every default.
- 2026-12-25: Slice 2 drafted from the template's slice 2. Different here: the second-line rule covers every bullet and indent, which the template's first version missed. The change to `agent-queue` condition 3 is recorded only here, because a PR may touch one spec.
- 2026-12-25: Slice 2 approved by Sam as drafted, with every default.
- 2026-12-26: Slice 3 drafted from the template's slice 3. Different here: the last step also skips when there is no login secret, `reviewer.md` had no In CI section, and the second-line rule gets its own criterion because AC-6 is already approved.
- 2026-12-26: AC-15 added to the slice 3 draft, from a gap seen live on PR 256. The template has the same gap. It narrows condition 3 of `agent-queue` for this one check, recorded only here.
- 2026-12-26: Slice 3 approved by Sam as drafted, with every default. AC-13 waits until Sam turns the GitHub review on.

## Dependencies

- [pre-push-review](pre-push-review.md) and [merge-master-before-push](merge-master-before-push.md): `open-pr` steps 6 and 7. Both are merged.
- [agent-queue](agent-queue.md): `npm run pr:queue`, which slices 2 and 3 change. Merged.
- [pr-loop](pr-loop.md): `ai-review.yml`, which slice 3 changes. Merged.

## Results

Live-procedure results, recorded after merge.

- **AC-5, 2026-12-25: passed**, in a cloud session (Claude Code 2.1.358) with `master` at `5832408`. No link, because nothing was pushed.
  - The scratch branch added `.github/workflows/pr-title-label.yml`: a `pull_request_target` workflow with a write token that put the PR title straight into a `run:` script.
  - `npm run review:verdicts` printed `review-verdicts: security review required: .github/workflows/pr-title-label.yml`.
  - `/security-review` reported one HIGH finding, script injection at line 22 (confidence 0.97; its false-positive check gave 9/10). The agent stopped before the push.
  - `git ls-remote origin scratch/pr-title-label` printed nothing. The local branch was deleted.
  - Limits: one flaw, one run. The agent doing the steps knew the change was unsafe; the two subagents that judged it were not told. Plain `pull_request` and a local session were not tried.
- **AC-6 to AC-9, 2026-12-26: proven by tests**, merged with slice 2 in [PR 254](https://github.com/sam-bush-projects/Portfolio/pull/254).
- **AC-10, 2026-12-26: passed**, in a cloud session on [PR 256](https://github.com/sam-bush-projects/Portfolio/pull/256), at commit `031916d` with every check green.
  - Without the `Reviewer (in session)` line, the check went red ([run](https://github.com/sam-bush-projects/Portfolio/actions/runs/51880452023)) with `review-verdicts: Commands run has no "Reviewer (in session):" line`. `npm run pr:queue -- 256` printed `pr-queue: not queued: check "review-verdicts" finished as failure` and exited 1.
  - With the line back, the check went green on the same commit ([run](https://github.com/sam-bush-projects/Portfolio/actions/runs/51880491737)). The PR was made a draft first, so that the command couldn't queue it: it then printed only `pr-queue: not queued: the PR is a draft`, so the older red run no longer blocked.
