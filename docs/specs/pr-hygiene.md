---
status: approved
phase: harness
packages: [root]
---

# pr-hygiene: a PR template with real headings, and the open-pr fixes from the template

## Problem

`.github/pull_request_template.md` is still GitHub's generic two-line template ("Describe your changes" and a checklist). It has no `Spec:` line, no acceptance-criteria table and no Risks section, so each agent writes its own layout and `scripts/pr-spec-path.mjs` finds the spec only if the agent remembers to name it. The `open-pr` skill also lacks fixes the template repo (`sam-bush-projects/ai-bootstrap`) learned the hard way: start from the latest `master`, check the commit right after making it, put unfixed reviewer findings under Risks, and mark a PR draft while fixing it. Ported from the template's `open-pr` and PR template, adapted to npm and `master`.

## Scope

In:

- A new `.github/pull_request_template.md` with fixed headings.
- `open-pr` Steps: branch from the latest `origin/master`; check `git show --stat HEAD` after the commit; write the body from the template, heading by heading; list unfixed reviewer should-fix findings under Risks; mark the PR draft before pushing a fix and ready again once green.
- `AGENTS.md`: one Conventions line, "start every task from the latest `master`".

Out:

- The in-session reviewer before the push, and the push gate → `pre-push-review` spec (sync item 3).
- The `Slice: <n> of <m>` line and the `slice:size` stop → `vertical-slices` spec (sync item 4).
- Merging `master` into the branch before each push → after the template's `merge-main-before-push` merges.
- Making `ai-review.yml` opt-in → decided in `pre-push-review`.

## Behaviour

**PR template** has these `##` headings, in order:

1. `What changed and why`: two to five bullets.
2. `Spec`: a line `Spec: docs/specs/<slug>.md`.
3. `Acceptance criteria`: a table with columns `AC`, `Proved by`, `Status`.
4. `Commands run`: each command with its result, including the last line of `npm run check`.
5. `Risks`: skipped checks and manual steps; reviewer should-fix findings not fixed here, each with a reason or follow-up; human-only steps with exact commands. "None" where empty.
6. `Reviewer checklist`: spec approved and linked; every AC has a test or a recorded live procedure; no test weakened, skipped or edited to pass; docs updated (`AGENTS.md`, spec index); no secrets; every check finished and green before merging. The agent ticks it (added 2026-12-26, see Ticking the checklist).

It ends with: "A human merges this PR. Agents never merge, approve or enable auto-merge."

**open-pr** Steps gain:

- Before any work: `git fetch origin master`, then `git switch --no-track -c <branch> origin/master` (or, if the session must keep its branch name and that branch's last PR merged, check `git log --oneline origin/master..HEAD` is empty first; if not, stop and ask).
- After the commit: `git show --stat HEAD`; the message and the file list must match what was staged, or fix with a new commit before pushing.
- The PR body is written from the template heading by heading, "None" where a section doesn't apply.
- Reviewer should-fix findings are fixed or listed under Risks with a reason or a follow-up.
- Before pushing a fix to an open PR: mark it draft (`gh api -X POST repos/{owner}/{repo}/pulls/{n}/ccr/convert_to_draft` where `gh pr` is unavailable, else `gh pr ready <n> --undo`), tell the human, and mark it ready once the fix's checks are green.

**Ticking the checklist** (added 2026-12-26, AC-6). A tick is a claim that the item is true for the commit on the PR.

- The agent that opens the PR ticks each of the first five items that it has checked itself against the diff.
- An item that isn't true, that it couldn't check, or that only a human can confirm stays empty, with a short reason after the item, on the same line.
- "Every check has finished and is green before merging" stays empty, with no reason, when the PR opens. The agent ticks it only after `npm run pr:queue` reports the PR queued, or already queued. An earlier edit of the description starts the `review-verdicts` check again, and `pr:queue` refuses a PR with a running check.
- After a fix, or a merge of `master` by hand, the agent goes through the list again while the PR is still a draft: it unticks what no longer holds, and always unticks the last item.
- When a human queues or merges the PR, the last item stays empty for them. This includes a PR that changes the live site while the agent has no yes for `--live`.
- Ticks replace no verdict, check or rule. No script checks the boxes.

## Acceptance criteria

- **AC-1:** Given `.github/pull_request_template.md`, when the test reads it, then its `##` headings are exactly the six above, in order, the Spec section has a `Spec: docs/specs/` line, and the Acceptance criteria section has a table with `AC`, `Proved by` and `Status` columns. Proof: `harness/pr-loop.test.js`
- **AC-2:** Given the PR template's example `Spec:` line with a real spec slug substituted, when `specPath()` from `scripts/pr-spec-path.mjs` reads it, then it returns that spec path. Proof: `harness/pr-loop.test.js`
- **AC-3:** Given `open-pr`, when the test reads its Steps, then one step runs `git fetch origin master` and `git switch --no-track -c`, a later step runs `git show --stat HEAD`, a step names `.github/pull_request_template.md`, and a step says to mark the PR draft before pushing a fix. Proof: `harness/skills.test.js`
- **AC-4:** Given `open-pr`, when the test reads it, then it says reviewer should-fix findings that are not fixed go under Risks. Given `AGENTS.md` Conventions, then it says to start every task from the latest `master`. Proof: `harness/skills.test.js`
- **AC-5:** The next PR opened after merge uses the new template, with every heading filled in or "None", and `ai-review` (when it runs) finds its spec. Live procedure.
- **AC-6 (2026-12-26):** Given the PR template and the `open-pr` skill, when the test reads them, then the template's Reviewer checklist has a comment that says the agent ticks what it has checked and leaves the rest empty with a reason; `open-pr` step 8 says the same and leaves the last item empty; its fix step (12) says to go through the list again before marking the PR ready and to untick the last item; its queue step (16) ticks the last item only after `npm run pr:queue` reports the PR queued; and its Never list forbids ticking an item the agent has not checked. Proof: `harness/pr-loop.test.js`

## Open questions

- Keep GitHub's "I have performed a self-review" checkbox? Default: no; the Reviewer checklist replaces it.

## Decisions

- 2026-12-17: drafted from the template's `open-pr` skill and PR template, as item 2 of the Portfolio sync proposal.
- 2026-12-17: approved by Sam.
- 2026-12-26: Sam asked for agents to tick the PR checklist, and approved AC-6. Ported from `sam-bush-projects/ai-bootstrap` PR 101. `AGENTS.md` doesn't change, because it is near its size limit and the skill holds the rule.

## Dependencies

- `pr-loop` (implemented), `skills` (implemented), `agent-commits` (PR #191, which edits the same `open-pr` step list).

## Results

- AC-1: pass. `harness/pr-loop.test.js`, `pr-hygiene`.
- AC-2: pass. `harness/pr-loop.test.js`, `pr-hygiene`.
- AC-3: pass. `harness/skills.test.js`, `pr-hygiene`.
- AC-4: pass. `harness/skills.test.js`, `pr-hygiene`.
- AC-5: pending after merge. Live procedure, on the next PR.
- AC-6: pass. `harness/pr-loop.test.js`, `pr-hygiene`.
