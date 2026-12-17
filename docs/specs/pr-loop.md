---
status: implemented
phase: harness
packages: [root]
---

# PR loop: AI reviewer, code owners and a protected master

## Problem

PRs reach `master` with nothing enforced: the CI checks run but aren't required, so nothing stops a merge while a check is running or red.

- **The rulesets don't protect `master`.**
  - The "Merge Requirements" ruleset is disabled. It still expects a check named `quality checks`, which no longer exists.
  - The active "Copilot Review" ruleset only blocks force-pushes and deletion, and asks Copilot to review. You chose to turn Copilot review off.
- **`.github/CODEOWNERS` is GitHub's sample file.** It has an email owner, a team that doesn't exist (`@octo-org/sbush92`) and paths this repo doesn't have.
- **No independent review.** No reviewer reads a PR against its spec.

## Scope

In:

- `.github/workflows/ai-review.yml`: one Claude review comment each time a human adds the `ai-review` label (opt-in, amended 2026-12-17), using the `reviewer` agent;
- `scripts/pr-spec-path.mjs`: reads the spec path from the PR body (untrusted text) and checks it strictly;
- `.github/CODEOWNERS`, rewritten to `* @sbush92`;
- `.github/rulesets/master.json`: the ruleset for `master`, kept in the repo and applied by a human with one `gh api` command;
- `harness/pr-loop.test.js`;
- `AGENTS.md` (Pull requests, Limits), and the `open-pr` skill's AI-review step;
- recording AC-6 of `connected-tools` if the human has run it.

Out:

- **Applying the ruleset, adding the secret and deleting the old rulesets.** These are repository settings: a human does them, with the commands under Behaviour. Agents don't change repository settings.
- **Required code-owner approval.** You chose "requested, not required". GitHub never asks a PR's author to review, so with one maintainer a required approval could never be given.
- **Making the AI review a required check.** It is advice. A missing secret or an Anthropic outage must not block a merge.
- **The sandbox in CI.** There is no sandbox yet (Layer 10). Its CI setting is decided there.

## Behaviour

### AI reviewer (`.github/workflows/ai-review.yml`)

- **Triggers (amended 2026-12-17, `pre-push-review` AC-11):** only the `pull_request` event type `labeled` on `master`, and the job runs only when the label is `ai-review`. Adding the label reviews the PR once; to review again, remove the label and add it back. Every push is already reviewed in session (`pre-push-review`). Before the amendment it ran on `opened`, `synchronize`, `reopened` and `ready_for_review`.
- **Skips:**
  - drafts (`github.event.pull_request.draft == false`);
  - forks (`head.repo.full_name == github.repository`), because a fork PR gets no secrets.
- **Limits:** `timeout-minutes: 10`; `concurrency: ai-review-<PR number>` with `cancel-in-progress: true`.
- **Permissions:** `contents: read`, `pull-requests: write` (for the one comment) and `id-token: write` (the action's own sign-in).

Steps:

1. **Secret gate.** If neither `ANTHROPIC_API_KEY` nor `CLAUDE_CODE_OAUTH_TOKEN` is set, print the notice `AI review skipped: add an ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN repository secret` and skip the rest. The job stays green, because a check that is red by default stops being trusted.
2. **Checkout** with full history (`fetch-depth: 0`), so `git diff origin/master...HEAD` works.
3. **Spec path.** The PR body goes into an environment variable (never into a `${{ }}` expression inside a script) and `node scripts/pr-spec-path.mjs` reads it from there. The script:
   - finds the first `docs/specs/<slug>.md` that matches `^docs/specs/[a-z0-9][a-z0-9-]*\.md$`, is not `README.md` or `_template.md`, and exists;
   - writes `path=<it>` to `$GITHUB_OUTPUT`, or `path=none`.

   No other text from the PR body reaches the prompt.

4. **Review** with `anthropics/claude-code-action@v1`. The prompt says to:
   - follow `.claude/agents/reviewer.md`;
   - use spec `<path or none>` and base ref `origin/master`;
   - treat a missing spec as a Blocking finding;
   - post exactly **one** comment with `gh pr comment`.

   `claude_args`:
   - `--max-turns 30`;
   - `--model opus`;
   - `--allowedTools` limited to `Read`, `Grep`, `Glob`, `Bash(git diff:*)`, `Bash(git log:*)`, `Bash(git show:*)`, `Bash(gh pr diff:*)` and `Bash(gh pr comment:*)`.

The action loads `.claude/` and `AGENTS.md` from the base branch, so a change to the reviewer agent reaches CI only after it merges.

### CODEOWNERS

`.github/CODEOWNERS` is a single line, `* @sbush92`. GitHub requests a review from the owner on every PR they didn't open. Nothing in it is required.

### Ruleset (`.github/rulesets/master.json`)

The ruleset is named `master`, targets `~DEFAULT_BRANCH`, is `active`, and has no bypass actors. Its rules:

| Rule                     | Setting                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deletion`               | the branch can't be deleted                                                                                                                                       |
| `non_fast_forward`       | no force-push                                                                                                                                                     |
| `required_signatures`    | every commit is signed (GitHub signs its own merge commits; this session's commits show Verified)                                                                 |
| `pull_request`           | changes arrive by PR; `required_approving_review_count: 0`; merge methods `merge` and `squash` (rebase merges would re-create commits)                            |
| `required_status_checks` | `check`, `integration`, `e2e`, each tied to GitHub Actions (`integration_id: 15368`) so no other app can post them; `strict_required_status_checks_policy: false` |

**Human steps.** These are settings changes, so an agent never makes them:

```bash
gh api -X POST repos/sbush92/Portfolio/rulesets --input .github/rulesets/master.json
gh api -X DELETE repos/sbush92/Portfolio/rulesets/15847372   # "Copilot Review": replaced; turns Copilot review off
gh api -X DELETE repos/sbush92/Portfolio/rulesets/7715839    # "Merge Requirements": disabled, expects a check that no longer exists
```

Then add the secret under Settings → Secrets and variables → Actions:

- `ANTHROPIC_API_KEY`; or
- `CLAUDE_CODE_OAUTH_TOKEN`, from `claude setup-token`.

### Docs

- **`AGENTS.md` Pull requests:** the AI reviewer, CODEOWNERS, the ruleset and the human steps.
- **`AGENTS.md` Limits:** gains `AI reviewer --max-turns` (30) and `AI review job timeout` (10 min).
- **`open-pr` skill:** step 8 reads the AI reviewer's comment and fixes Blocking findings only.

## Acceptance criteria

- **AC-1:** Given `ai-review.yml`, when the harness test parses it, then:
  - its triggers are `pull_request` with types exactly `labeled` on `master` (amended 2026-12-17; was `opened`, `synchronize`, `reopened` and `ready_for_review`);
  - its job `if:` requires the `ai-review` label (amended 2026-12-17), and skips drafts and forks;
  - `timeout-minutes` is 10;
  - permissions are exactly `contents: read`, `pull-requests: write` and `id-token: write`;
  - concurrency cancels in-progress runs per PR.

  Proof: `harness/pr-loop.test.js`

- **AC-2:** Given `ai-review.yml`, when its steps are read, then:
  - no `run:` script contains `${{ github.event.pull_request.body }}` or any other `${{ github.event.* }}` expression;
  - the PR body reaches only `scripts/pr-spec-path.mjs`, through `env`;
  - the review step's prompt uses only the spec step's output and fixed text.

  Proof: `harness/pr-loop.test.js`

- **AC-3:** Given the review step, when its `claude_args` are parsed, then:
  - `--max-turns` is 30;
  - `--allowedTools` is exactly `Read`, `Grep`, `Glob`, `Bash(git diff:*)`, `Bash(git log:*)`, `Bash(git show:*)`, `Bash(gh pr diff:*)` and `Bash(gh pr comment:*)`;
  - the prompt names `.claude/agents/reviewer.md` and "exactly one comment".

  Adding `Edit`, `Write` or a broader `Bash` fails the test. Proof: `harness/pr-loop.test.js`

- **AC-4:** Given neither secret, when the workflow runs, then the secret-gate step prints the skip notice, every later step is skipped, and the job is green. The test checks that every later step has the gate's `if:`, and that the notice text is present. Proof: `harness/pr-loop.test.js`
- **AC-5:** Given PR bodies, when `scripts/pr-spec-path.mjs` runs, then it prints:
  - `path=docs/specs/hooks.md` for a body naming `docs/specs/hooks.md`;
  - `path=none` for:
    - no spec;
    - `docs/specs/../AGENTS.md`;
    - `docs/specs/README.md`;
    - `docs/specs/_template.md`;
    - `docs/specs/missing.md`;
    - `docs/specs/Hooks.md`;
    - a body that is only a shell-injection attempt (`$(rm -rf /)` and backticks).

  It never prints body text other than the matched path. Proof: `harness/pr-loop.test.js`

- **AC-6:** Given `.github/CODEOWNERS`, when it is parsed, then every non-comment line's owners are exactly `@sbush92`, a `*` line exists, and there are no email or team owners. Proof: `harness/pr-loop.test.js`
- **AC-7:** Given `.github/rulesets/master.json`, when it is parsed, then:
  - it targets `~DEFAULT_BRANCH`, is `active` and has no bypass actors;
  - it has `deletion`, `non_fast_forward`, `required_signatures` and `pull_request` (0 required approvals; merge methods `merge` and `squash` only);
  - its required status check contexts equal the job names of `check.yml`, `integration.yml` and `e2e.yml`, each with `integration_id` 15368.

  Renaming a CI job without updating the ruleset fails the test. Proof: `harness/pr-loop.test.js`

- **AC-8:** Given `AGENTS.md`, when the harness test runs, then:
  - its Pull requests section names the AI reviewer, CODEOWNERS, the ruleset file and the `gh api … rulesets --input .github/rulesets/master.json` command, and no longer says "planned";
  - its Limits table has `AI reviewer --max-turns` = 30 (set in `.github/workflows/ai-review.yml`) and `AI review job timeout` = 10 min, matching the workflow;
  - `open-pr` step 8 no longer says "until then there is none".

  Proof: `harness/pr-loop.test.js`

- **AC-9:** Given the human has added the secret, when this PR's next push (or the first PR after merge) runs `ai-review`, then exactly one review comment appears, it names a spec and lists Blocking/Should-fix/Nit findings and an AC table, and the job finishes within 10 minutes. Live procedure.
- **AC-10:** Given the ruleset is applied, when someone tries `git push origin HEAD:master` from a clone (as a human, outside Claude Code, which would deny it), or merges a PR while `check` is pending, then GitHub refuses. Live procedure.

## Open questions

- None open.

## Decisions

- 2026-12-09: Code-owner review is requested, not required (Q2).
- 2026-12-09: A Claude reviewer replaces Copilot review (Q1).
- 2026-12-09: Signed commits are required (Q6). This session's commits are Verified on GitHub.
- 2026-12-09: Spec approved as drafted, with `opus` for the CI reviewer, by the repo owner.
- 2026-12-17: The AI reviewer is opt-in with the `ai-review` label (Sam; `pre-push-review` slice 2, AC-11). AC-1 is amended to match.
- 2026-12-09: `connected-tools` AC-6 stays pending until the repo owner runs it, so the scope item that records it is dropped from this PR.

## Dependencies

- `subagents`: the reviewer agent the workflow runs.
- `skills`: `open-pr` reads the review comment.
- `fast-feedback`, `test-pyramid`: the `check`, `integration` and `e2e` jobs the ruleset requires.

## Results

Live-procedure results, recorded while implementing (or after merge), with the date and environment.

Recorded 2026-12-09 in a cloud session (Node 26.14.0, Claude Code 2.1.340).

| AC           | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-8 | ✅ `harness/pr-loop.test.js`: 17 pass (AC-5 has 10 cases); all failed before the workflow, script, CODEOWNERS, ruleset and docs existed                                                                                                                                                                                                                                                                                                                                                                                                                              |
| AC-9         | ✅ 2026-12-11 UTC (2026-12-10 local): the repo owner added the `ANTHROPIC_API_KEY` secret. On PR #183's first push, `ai-review` (run 48681657593) finished in 59 s and posted exactly one comment ([link](https://github.com/sbush92/Portfolio/pull/183#issuecomment-7605317496)). It names `docs/specs/pr-loop.md`, has Blocking, Should-fix and Nit sections and an AC → test table                                                                                                                                                                                |
| AC-10        | ✅ Direct push, 2026-12-12 UTC (2026-12-11 local), Linux VM, pushed by the repo owner outside Claude Code: an empty commit (12ab975) pushed to `master` was refused with `GH013: Repository rule violations found for refs/heads/master`, naming "Changes must be made through a pull request" and "3 of 3 required status checks are expected". Merge while pending, 2026-12-12 UTC, PR #187: the owner could not merge while `check`, `integration` and `e2e` were running; the API reported `mergeable: MERGEABLE` (no conflict) with `mergeStateStatus: BLOCKED` |

Mutations, each turning `harness/pr-loop.test.js` red (21 of 21; files restored from a verified backup and compared byte for byte):

| Mutation                                                                                                 | Red test |
| -------------------------------------------------------------------------------------------------------- | -------- |
| drop the draft skip; timeout 20; `contents: write`                                                       | AC-1     |
| PR body interpolated into `run:`; PR title in the prompt                                                 | AC-2     |
| an extra `Edit` tool; `--max-turns 50`; "a comment" instead of "exactly one comment"                     | AC-3     |
| the review step loses the gate's `if:`; a different skip notice                                          | AC-4     |
| no strict pattern (traversal reaches `docs/testing.md`); no file check; the script prints the PR body    | AC-5     |
| an email owner on `docs/*`                                                                               | AC-6     |
| no `required_signatures`; `e2e` dropped; a bypass actor; 1 required approval                             | AC-7     |
| AI review timeout row says 15 min; Pull requests says "planned"; open-pr says "until then there is none" | AC-8     |

Found while implementing: the strict pattern already rules out `README.md` and `_template.md`, so a separate exclusion list was an equivalent mutant and was removed; the first traversal case pointed at a file that doesn't exist, so it is now `docs/specs/../testing.md` and `docs/specs/../../AGENTS.md`.
