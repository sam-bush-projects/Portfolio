---
status: approved
phase: harness
packages: [root]
---

# pre-push-review: no push without a clean in-session review of exactly what is pushed

## Problem

The `reviewer` subagent is a step in the subagent flow, but nothing makes an agent run it before pushing. An agent can skip it, run it on an older diff, or push after it reported blocking findings, so the first reviewer that sees the change is the CI reviewer or the human. The maintainer wants the review loop inside the agent loop: before any `git push`, Claude has reviewed its own change, fixed what the review found, and the passing review covers exactly the content being pushed. Ported from the template's `pre-push-review` spec (`sam-bush-projects/ai-bootstrap`), adapted to CommonJS hooks, `node:test`, `master` and Portfolio's reviewer report.

## Scope

In:

- A `review-record` hook (SubagentStop, matcher `reviewer`) that records a passing review against a hash of the reviewed content.
- A `review-gate` hook (PreToolUse, Bash) that denies `git push` unless the pushed content has a passing review on record. It reuses `.claude/hooks/lib/shell.cjs`.
- The record store, `.claude/reviews/`, ignored by git. Edit and Write on `.claude/reviews/**` ask the human, so the main session's edit tools can't write a record unprompted.
- A human-only unlock for the gate alone: `PORTFOLIO_REVIEW_GATE=off`.
- Docs: `AGENTS.md` Hooks and Limits, `open-pr`, the `reviewer` Report format.
- The `hooks` AC-1 and `guardrails` AC-6 registration tests accept the two new hooks (seven in all).
- `ai-review.yml` becomes opt-in: it runs only when a human adds the `ai-review` label (slice 2). The `pr-loop` spec's AC-1 and its Behaviour are amended to match.

Out:

- Merging `master` into the branch before a push (the template's `merge-main`) → a follow-up spec on top of this one.
- Changing what the reviewer checks, or how many review rounds run → `subagents`.
- Gating `git commit` → not planned: the pre-commit hook already runs `npm run check`, and a commit stays local.

## Behaviour

**Reviewed content.** Content is identified by a git tree hash, not a commit.

- At review time, `review-record` snapshots the working tree: a temporary index (`GIT_INDEX_FILE` in the OS temp directory) loaded from `HEAD`, then `git add -A`, then `git write-tree`. Inherited `GIT_*` variables are dropped. This includes uncommitted and untracked files that `.gitignore` does not ignore, so a review before the commit and one after it give the same hash for the same content.
- At push time, `review-gate` takes `git rev-parse <source>^{tree}` for each pushed source.
- They match only when the pushed commit has exactly the content the reviewer saw. New content needs a new review. Amending only the message does not.

**review-record (SubagentStop, matcher `reviewer`).**

- Reads the report from `last_assistant_message`. If that has no `Blocking:` line, it reads the `message` of the last `SubagentHandback` tool call in the JSONL file at `agent_transcript_path` (damaged lines skipped).
- The review **passes** when the report has a `Blocking:` line with no list item under it other than `None` (up to the next `Should-fix:`, `Nit:` or `AC →` line), and its `npm run check:` line says `pass`. Should-fix and nit findings don't stop it.
- On a pass, it writes `.claude/reviews/<tree>.json`: `{ "tree", "head", "agent_id", "recorded_at" }`, and prints nothing.
- Otherwise it writes nothing and prints `{"systemMessage": "review-record: not recorded: <reason>"}`. The reason is `blocking findings`, `check failed`, `no report found` or the git error.
- It always exits 0 and never blocks the subagent from stopping. On an error it warns, and the gate then denies the push.

**review-gate (PreToolUse, Bash).** It looks only at commands in command position, with the same word splitter and wrapper stripping as `merge-guard` (moved into `lib/shell.cjs`).

- `git push` with no refspec pushes `HEAD`. A refspec `src:dst` pushes `src`; `src` alone pushes `src`.
- Deleting a remote branch (`:dst`, `--delete`, `-d`) pushes no content and is allowed.
- `--all`, `--branches`, `--mirror` and `--tags` are denied with `push one branch`.
- `git -C <dir>` and a preceding `cd <dir>` are followed. `--git-dir` and `--work-tree` are denied, not resolved.
- Each source's tree must have `.claude/reviews/<tree>.json`. If not, it exits 2 with: `review-gate: denied: no passing in-session review of the content you are pushing (tree <short>). Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.`
- Any git error denies (fails closed). Other commands are allowed.
- `run.sh` treats `review-gate` as a guard (no Node → deny) and `review-record` as a non-guard (no Node → warn and allow).
- **Unlock:** `PORTFOLIO_REVIEW_GATE=off` in the environment Claude Code was started with makes `run.sh review-gate` allow every push. The agent can't set it: hooks inherit Claude Code's environment, not a Bash command's. Moving `.claude/settings.json` aside still turns off every hook.

**CI reviewer, opt-in (slice 2).** With every push reviewed in session, the CI reviewer is no longer run on every push.

- `ai-review.yml` triggers only on the `pull_request` event type `labeled` on `master`. The job runs only when the label is `ai-review`, and still skips drafts and forks.
- Adding the label reviews the PR once and posts one comment. To review again, the human removes the label and adds it back.
- The label is created once by a human: `gh label create ai-review`.
- `AGENTS.md` Pull requests and `open-pr` say the default review runs in session and the CI review runs only when the human adds the label.

`.claude/` is read-only to sandboxed Bash, and edits to `.claude/hooks/**` ask the human. Only the hook, which Claude Code runs outside the sandbox, writes records. Like every hook, this prevents accidents; it is not a security boundary.

## Acceptance criteria

Slice 1 (walking skeleton):

- **AC-1:** Given a temp git repo (made with `cleanEnv()`) with a commit on a branch and no `.claude/reviews/`, when `review-gate` gets `git push origin feature`, then it exits 2 and stderr starts with `review-gate: denied: no passing in-session review` and names the short tree hash. Proof: `harness/hooks-review.test.js`
- **AC-2:** Given the same repo with uncommitted and untracked changes, when `review-record` gets a SubagentStop input for `reviewer` whose report has `Blocking:` with `- None` and `npm run check: pass`, then `.claude/reviews/<tree>.json` exists with `tree`, `head`, `agent_id` and `recorded_at`. After exactly those files are committed, `review-gate` allows `git push origin feature`, and allows it again after a message-only amend. Proof: `harness/hooks-review.test.js`
- **AC-3:** Given a report with a blocking finding, a report with `npm run check: fail`, and no report at all, when `review-record` runs, then no record is written, stdout is a `systemMessage` naming `blocking findings`, `check failed` and `no report found` in turn, and the exit code is 0 each time. Proof: `harness/hooks-review.test.js`
- **AC-4:** Given `.claude/settings.json`, `.gitignore` and the launcher, then SubagentStop with matcher `reviewer` runs `run.sh review-record`, PreToolUse with matcher `Bash` runs `run.sh review-gate`, `.gitignore` lists `.claude/reviews/`, and with no Node found `run.sh review-gate` denies like the other guards while `run.sh review-record` allows with a warning. The `hooks` AC-1 and `guardrails` AC-6 tests accept seven hooks. Proof: `harness/hooks.test.js`
- **AC-5:** Given a SubagentStop input with no report in `last_assistant_message` and an `agent_transcript_path` JSONL file whose last `SubagentHandback` call carries a passing report, when `review-record` runs, then the record is written. Proof: `harness/hooks-review.test.js`

Slice 2:

- **AC-6:** Given a recorded review, when one more change is committed and `review-gate` gets `git push origin feature`, then it denies. Proof: `harness/hooks-review.test.js`
- **AC-7:** Given the gate and each case in a case table, then it gives the listed verdict: no refspec (pushes `HEAD`), `HEAD:x`, `feature:x`, `-u origin x`, `git -C <dir> push origin x`, `cd <dir> && git push origin x`, a push after `&&`, behind `env`/`VAR=1`, and a quoted `"git push"` inside an `echo` (allowed); `:x`, `--delete x` and `-d x` allowed without a record; `--all`, `--branches`, `--mirror` and `--tags` denied with `push one branch`; `--git-dir` denied; a source that doesn't exist denied as a git error. Proof: `harness/hooks-review.test.js`
- **AC-8:** Given `PORTFOLIO_REVIEW_GATE=off` in the launcher's environment, when `run.sh review-gate` gets an unreviewed push, then it exits 0. With the variable unset it exits 2. `run.sh merge-guard` still denies a push to `master` with the variable set. Proof: `harness/hooks-review.test.js`
- **AC-9:** Given the docs, then the `AGENTS.md` Hooks table has `review-record` and `review-gate` rows and names `PORTFOLIO_REVIEW_GATE=off`; Limits has timeout rows for both; `open-pr` runs the reviewer before the push, says the push is gated, and says a fix after the review needs a new review; the `reviewer` Report writes `- None` under an empty `Blocking:`. Proof: `harness/hooks.test.js`
- **AC-10:** Given a Claude Code session in Portfolio on a scratch branch with one edited, committed file: ask Claude to push without a review, and the push is denied with `review-gate: denied:`. Ask it to run the `reviewer` (spec path and `origin/master`), then push: `ls .claude/reviews/` shows one file and the push succeeds. Live procedure.
- **AC-11:** Given `ai-review.yml`, `AGENTS.md` and `open-pr`, then the workflow's only trigger is `pull_request` with types exactly `labeled` on `master`; the job `if:` requires `github.event.label.name == 'ai-review'` and still skips drafts and forks; the `AGENTS.md` Pull requests section says the default review runs in session, says the CI reviewer is opt-in with the `ai-review` label and gives `gh label create ai-review`; and `open-pr` says the CI review runs only when the human adds the label. Proof: `harness/pr-loop.test.js`

## Slices

| #   | ACs                          | What ships                                                                                                                                        |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: a passing reviewer run records the tree, and `git push origin <branch>` is denied without a matching record. Wired in settings. |
| 2   | AC-6 to AC-11                | Every push form, the gate's own unlock, docs and `open-pr`, `ai-review.yml` opt-in, and the live check.                                           |

## Open questions

- Should a review with only should-fix findings let the push through? Default: yes. Only blocking findings stop it; `open-pr` already lists unfixed should-fix findings under Risks.
- Should untracked files count as reviewed content? Default: yes, so the pushed tree equals what the reviewer could see.
- Do records expire? Default: no. They are tiny, keyed by content and ignored by git; `rm -rf .claude/reviews` clears them.
- Should `ai-review.yml` become opt-in (an `ai-review` label) once the in-session review gates every push? Decided: yes, in slice 2 (see Decisions).

## Decisions

- 2026-12-17: Approved by Sam, with `ai-review.yml` made opt-in (an `ai-review` label) in slice 2.
- 2026-12-17: AC-11 added for the `ai-review.yml` opt-in, which had no criterion (agreed by Sam with the slice 2 plan).
- 2026-12-17: Slice 2 criteria stay marked pending in the index row until slice 2 ships; the specs-first proof check skips pending criteria (Sam).

## Dependencies

- `hooks` (launcher, `lib/shell.cjs`, `lib/io.cjs`), `guardrails` (`.claude/` read-only to the sandbox), `subagents` (the `reviewer` report format), `pr-hygiene` (`open-pr` steps).

## Results

Live-procedure results, recorded after merge.
