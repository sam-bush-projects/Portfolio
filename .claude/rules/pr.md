---
paths:
  - ".github/**"
  - "scripts/{pr-queue,pr-spec-path,pr-conflicts,merge-tree,conflict-autofix,setup-check,review-verdicts,pr-verdicts,security-paths}.mjs"
  - "scripts/push-merge.sh"
  - "harness/{pr-*,conflict-autofix*,check-workflow,review-verdicts}.test.js"
---

# Pull requests

Detail behind the Pull requests section of `AGENTS.md`. Specs: `docs/specs/pr-loop.md`, `docs/specs/pre-push-review.md`, `docs/specs/conflict-autofix.md`, `docs/specs/review-verdicts.md`, `docs/specs/cross-pr-conflicts.md`. The commands for every human step are in `docs/setup.md`.

- **Size:** `open-pr` runs `npm run slice:size` before the commit and stops to ask a human over the hard cap or with two specs.
- **Conflicts between open PRs:** GitHub checks each PR only against `master`. Before every push, `open-pr` runs `scripts/pr-conflicts.mjs`, which simulates merging the branch with each other open PR from this repository (`scripts/merge-tree.mjs`, shared with `conflict-autofix.mjs`). A conflict goes under the PR's Risks and stops neither the push nor the queue. `.github/workflows/pr-conflicts.yml` also checks every pair of open PRs with `--all --json`, running `master`'s script, and keeps one comment on each PR that conflicts. PRs from forks are left out. It isn't a required check and a conflict never turns it red; its runs wait in line and none is cancelled.
- **Review in session:** the `reviewer` gets only the spec path and `origin/master`. The `review-gate` hook denies a push without a passing review of exactly the pushed content, and a push of a branch behind the local `origin/master` (`docs/specs/merge-master-before-push.md`).
- **Security review:** before every push, `open-pr` runs `npm run review:verdicts`, and /security-review if a path in `.github/security-paths.txt` changed. Its verdict goes under Commands run.
- **Review lines check:** `review-verdicts.yml` runs `scripts/review-verdicts.mjs --check` on a PR's description and is red when a review line is missing or not passing. Fix the description (`open-pr` step 11). It isn't required, but `npm run pr:queue` refuses a red one; a newer `success` run on the same commit clears it. It skips drafts, forks and Dependabot PRs. `pr:queue` also wants a `success` run on the head commit, not just a `skipped` one, except on Dependabot's PRs; editing the description runs the check.
- **AI reviewer (opt-in):** `ai-review.yml` runs the `reviewer` agent when a human adds the `ai-review` label to a non-draft PR from this repository, and posts exactly one comment. The job fails unless the reviewer's verdict is `pass`: a red `ai-review` check stops `npm run pr:queue`, while a human can still merge. To review again, remove the label and add it back. It is read-only: 30 turns, `opus`, and only read, `git diff/log/show`, `gh pr diff` and `gh pr comment`. Without an `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` repository secret it skips with a notice and stays green. Fix its blocking findings; reply to the rest. A human creates the label once.
- **Conflict autofix:** after each merge, `conflict-autofix.yml` has Claude merge `master` into the open PRs that now conflict and pushes a signed merge commit. It never touches PRs from forks or `master`. A PR it can't fix gets the `conflict-autofix-failed` label and a comment, and is skipped until the label is removed (`open-pr`); `no-conflict-autofix` skips a PR for good. It is off until a human does its steps, which also say how to turn it off.
- **A workflow that runs `master`'s copy of a script** (`pr-conflicts.yml`, for example) fails on a PR that makes the workflow use an option `master`'s script doesn't have yet. Merge the script first, then the workflow that uses the option, in its own PR. If one PR must have both, add a step that skips with a notice while `master`'s script lacks the option, as `pr-conflicts.yml` does for `--all`, and remove it later. Without that step, say under Risks that the red run is expected; `npm run pr:queue` refuses a red check, so a human has to merge it.
- **CODEOWNERS:** `.github/CODEOWNERS` requests a review from @sbush92. Nothing requires it.
- **Ruleset:** `.github/rulesets/master.json` is the `master` branch ruleset: PRs only, signed commits, no force-push or deletion, and `check`, `integration` and `e2e` must pass. A human applies it, then deletes any older ruleset.
- **Merge queue:** `master` has one. Every workflow behind a required check also triggers on `merge_group`; without it, queued PRs wait until the queue drops them.
- **CodeQL:** default setup, a repository setting (Settings → Code security → CodeQL analysis). A human changes it when a PR adds or removes a language; the PR lists that step under Risks.
