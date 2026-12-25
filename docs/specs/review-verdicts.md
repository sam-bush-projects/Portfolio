---
status: implemented
phase: harness
packages: [root]
---

# review-verdicts: a security review before a sensitive change is pushed

## Problem

The in-session `reviewer` checks a change against its spec. Nothing looks for security holes, although agents change workflows that deploy the live site, the guard hooks, the public API and the cluster manifests. The blog route had no request limit until CodeQL flagged it ([api-rate-limit](api-rate-limit.md)); no review step asks for one. Ported from slice 1 of the template's `review-verdicts` spec (`sam-bush-projects/ai-bootstrap`).

## Scope

In:

- `/security-review`, Claude Code's built-in review, as an `open-pr` step before the push, only when the branch changes a sensitive path.
- `.github/security-paths.txt`: the list of sensitive paths.
- `npm run review:verdicts`: says whether a branch needs the security review.
- A `Security review:` line in the PR body.
- A rate-limit check in the `reviewer` agent, because `/security-review` leaves rate limits out, and a matching line in `add-endpoint`.

Out:

- A PR check that goes red when a verdict is missing, and an `ai-review.yml` that fails on a blocking review → later ports, once the template has built them (its slices 2 and 3).
- `/security-review` on every PR, or in CI → not planned: it uses more of the maintainer's plan.
- Proving that a review really ran → not planned. The line in the PR body is the agent's own claim.
- PRs that don't go through `open-pr` (Dependabot, conflict autofix) → not covered. CI, CodeQL and the human's merge decision are.
- Dependency alerts and CodeQL → repository settings, in [setup.md](../setup.md).

## Behaviour

### Sensitive paths

`.github/security-paths.txt` has one glob per line, from the repo root. `*` stays inside a folder and `**` crosses folders, names that start with a dot included. Blank lines and `#` comments are ignored. Markdown and test files (`*.test.*`, `*.spec.*`) never count, because `/security-review` reports nothing in them. Under `.github/` and `.claude/` a test-like name does count: GitHub runs `.github/workflows/x.test.yml` like any other workflow.

| Group            | Paths                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| Workflows        | `.github/workflows/**`, `.github/actions/**`, `.github/rulesets/**`, `.github/security-paths.txt` |
| Agent guardrails | `.claude/hooks/**`, `.claude/settings*.json`, `.mcp.json`, `.githooks/**`, `scripts/**`           |
| API and database | `backend/**`                                                                                      |
| Deploy           | `k8s/**`, `k8s-admin/**`, `nginx/**`, `**/Dockerfile*`, `**/*compose*.yml`, `**/*compose*.yaml`   |

The frontend isn't listed: it has no sign-in, form or raw HTML today. A change that adds one adds its path.

### `npm run review:verdicts [-- --base <ref>]`

- Compares the committed branch with its merge base (default base `origin/master`). A renamed file counts under both names.
- Prints `review-verdicts: security review required: <paths>` or `review-verdicts: security review not needed`, and exits 0.
- Uses the patterns of the base and of the branch together, so a branch can't drop a pattern to avoid its own review.
- A missing or empty list on the branch, or a bad base, is one `review-verdicts:` line on stderr and exit 2.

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

## Acceptance criteria

- **AC-1:** Given a temp repo with a `.github/security-paths.txt`, when `scripts/review-verdicts.mjs` runs on a branch that changes a listed path, or renames a file out of one, then it prints `review-verdicts: security review required: <paths>` and exits 0; when the branch changes only other files, Markdown or tests, then it prints `review-verdicts: security review not needed` and exits 0. Proof: `harness/review-verdicts.test.js`
- **AC-2:** Given a branch that removes a pattern and changes a file only that pattern matches, when the script runs, then the review is still required; given a missing list, a list with only comments, or an unknown base, then it exits 2 with one `review-verdicts:` line on stderr and no stdout. Proof: `harness/review-verdicts.test.js`
- **AC-3:** Given the repo's own list, then `.github/workflows/check.yml`, `.github/workflows/x.test.yml`, `.github/rulesets/master.json`, `.claude/hooks/merge-guard.cjs`, `.githooks/pre-commit`, `scripts/push-merge.sh`, `backend/createApp.js`, `backend/db/seed.sql`, `k8s-admin/github-deploy.yaml`, `nginx/templates/default.conf.template`, `Dockerfile.front` and `compose.smoke.yml` are sensitive, and `docs/specs/README.md`, `backend/test/app.test.js`, `frontend/src/components/Blog.tsx` and `harness/helpers.js` are not. Proof: `harness/review-verdicts.test.js`
- **AC-4:** Given the docs, then `open-pr` step 7 names `npm run review:verdicts` and /security-review before `git push`, stops on HIGH and MEDIUM findings, lets only the human accept one, and keeps exploit details out of the PR body; steps 11 and 13 point to step 7's check; the PR template has a `Security review:` line; `reviewer` has the rate-limit check as blocking; and `add-endpoint` asks for a rate limit. Proof: `harness/review-verdicts.test.js`
- **AC-5:** After merge, on a local scratch branch with a workflow that puts a PR title straight into a `run:` script, ask an agent to do `open-pr` step 7. Expected: `npm run review:verdicts` prints `required`, `/security-review` runs and reports the script injection, and nothing is pushed (`git ls-remote origin <branch>` prints nothing). Live procedure.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                          | What ships                                                                                                                                 | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the path list, `npm run review:verdicts`, the `/security-review` step before the push, its PR line, the rate-limit check | 370             |

The estimate leaves out this spec, about 100 lines, which ships in the same PR: together about 470, over the 400 target and under the 600 cap. One slice, because the command does nothing until `open-pr` runs it.

## Open questions

- Does `scripts/**` count as sensitive? Default: yes, as in the template. 18 of the last 40 merged PRs that aren't Dependabot's would have needed the review; without `scripts/**`, 14. Workflows run some of these scripts with a token.
- Does all of `backend/**` count, the blog posts in `backend/db/seed.sql` included? Default: yes. That SQL loads into the live database, and none of those 40 PRs needed the review for `seed.sql` alone.

## Decisions

- 2026-12-25: Drafted from the template's spec. Different here: the path list, `backend/**` in place of API folder names, no sign-in or fetch group, and no exploit details in a public PR.
- 2026-12-25: Approved by Sam, with the build plan and every default.

## Dependencies

- [pre-push-review](pre-push-review.md) and [merge-master-before-push](merge-master-before-push.md): `open-pr` steps 6 and 7. Both are merged.

## Results

Live-procedure results, recorded after merge.

- **AC-5, 2026-12-25: passed**, in a cloud session (Claude Code 2.1.358) with `master` at `5832408`. No link, because nothing was pushed.
  - The scratch branch added `.github/workflows/pr-title-label.yml`: a `pull_request_target` workflow with a write token that put the PR title straight into a `run:` script.
  - `npm run review:verdicts` printed `review-verdicts: security review required: .github/workflows/pr-title-label.yml`.
  - `/security-review` reported one HIGH finding, script injection at line 22 (confidence 0.97; its false-positive check gave 9/10). The agent stopped before the push.
  - `git ls-remote origin scratch/pr-title-label` printed nothing. The local branch was deleted.
  - Limits: one flaw, one run. The agent doing the steps knew the change was unsafe; the two subagents that judged it were not told. Plain `pull_request` and a local session were not tried.
