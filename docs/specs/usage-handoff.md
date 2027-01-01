---
status: implemented
phase: harness
packages: [root]
evidence-date: 2026-12-26
---

# usage-handoff: hand off before a usage limit, and pick work up easily

## Problem

A claude.ai subscription has a 5-hour and a 7-day usage limit. A session that hits one stops mid-step, and what it was doing is lost with its context: the next session rebuilds it from the diff. The model never sees how close the limit is. Starting again is also harder than it should be: nothing lists which handoffs are open, and finished handoffs and merged branches pile up. Ported from the template's spec of the same name (`sam-bush-projects/ai-bootstrap` PRs 111 to 114, 119, 121 and 124).

## Scope

In:

- A project status line that saves the usage percentages, and a `usage-watch` hook that tells the model to hand off when one passes a threshold.
- A rule to keep the handoff current after every step, with a `Now:` line in the handoff template.
- Handoffs for work without a spec (a CI fix, a retro).
- `npm run handoffs`, which lists open handoffs and the cleanup that is due, and a `resume` skill that uses it.
- Finished handoffs are deleted, and `npm run check` fails on one that stays.

Out:

- Waiting for the limit to reset and going on: a setting of Claude Code itself, and a human's choice.
- Handing off when the context fills up: [session-per-slice](session-per-slice.md) already covers it.
- Cloud threads: they don't run this status line, so they get no warning. The rule to keep the handoff current still covers them.
- API-key and gateway sessions (`rate_limits.spend_limit`): not planned.
- Deleting remote branches, or anyone's branch without asking: never automatic.

## Behaviour

**Status line.** `.claude/settings.json` sets `statusLine` to `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh statusline`. Claude Code gives usage percentages only to the status line. `.claude/hooks/statusline.cjs` reads its JSON from stdin:

- With `rate_limits.five_hour` or `rate_limits.seven_day`, it writes `.claude/usage.json`, `{"at": <epoch s>, "five_hour": {"used_percentage": n, "resets_at": t}, "seven_day": {…}}`, and prints `<model> · 5h 23% · 7d 41%`. A window that is absent from the input is left out of both.
- With neither, it leaves the file alone and prints `<model>`.
- On bad input, or when `run.sh` finds no Node, it prints nothing on stdout and exits 0.

**Hook.** `.claude/hooks/usage-watch.cjs` runs on `UserPromptSubmit` and on `PostToolUse` for every tool, with a 10 s timeout. It reads `.claude/usage.json` and the `Usage handoff threshold` row of `AGENTS.md` Limits (percent; 85 if the row is missing). For each window at or over the threshold that hasn't reset yet, it adds one line to the model's context:

`usage-watch: 5-hour limit at 87% (resets 2026-12-17 22:00 UTC). Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the session. Commit and push only as AGENTS.md Boundaries allow.`

- It warns once per session and window, and remembers that in `.claude/usage-warned.json`. A window that has reset, or another session, warns again.
- It is silent in subagents, which can't hand off.
- It fails open: with no file, a corrupt file or any error, it prints nothing and exits 0. It uses Node built-ins only, so it works before `npm install`.
- Both JSON files are git-ignored.

**Handoffs.** `AGENTS.md` Sessions says to update the handoff's `Now:` line after every finished step, and to hand off at the usage threshold. `Now:` is a line in **Next session** with the branch, uncommitted files, the last `npm run check` result and the next action. A handoff with `spec: none` needs only a **Next session** with a `Now:` line.

**`npm run handoffs`** (`scripts/handoffs.mjs`) is read-only, never fetches and uses Node built-ins only. It prints:

- `open: docs/handoffs/<file> · <first slice not merged, with its state> · Now: <text>` for each open handoff, by file name. The middle part is `no slices` for `spec: none`, and `all slices merged` when only a live check is left. With no `Now:` line it says `Now: none`. With no open handoff it prints `handoffs: nothing to pick up`.
- `cleanup: docs/handoffs/<file> (spec <status>)` for a handoff whose spec is `implemented` or `superseded`.
- `cleanup: branch <name> (merged into origin/master)` for a local branch that would change nothing if merged into `origin/master`. PRs here are squash-merged, so a branch's own commits never reach `master`. The current branch and `master` are never listed. A branch can be missed when `master` has since changed the same lines.
- `cleanup: worktree <path> (branch <name> merged)` for a worktree under `.claude/worktrees/` on such a branch.
- `handoffs: nothing to clean up` when no cleanup is due.

It exits 0, or 1 with one `handoffs: <reason>` line on stderr and nothing on stdout when git fails or `origin/master` is missing.

**`resume` skill.** For a session that starts from a handoff's start line, or with no task named:

1. Start from the latest `master` and run `npm run handoffs`.
2. Open work: take the handoff the human named, or the only open one. With several and none named, ask. Go on from its `Now:` line, and never review its plan again.
3. Nothing open: do the cleanup. Ask once before `git worktree remove` and `git branch -d`. Git refuses `-d` for most squash-merged branches: report those and give the human the `git branch -D` command.
4. Report what was picked up or cleaned.

**Finished handoffs.** The PR that sets a spec to `implemented` or `superseded` deletes its handoff; git history keeps it. `checkHandoffs()` fails one that stays. Slice 4 deletes the five that are finished today: `commit-conventions`, `cross-pr-conflicts`, `evidence-based-recommendations`, `retro-collect-accuracy` and `setup-check`. Follow-ups still open in them move to that PR's Risks.

## Acceptance criteria

- **AC-1:** Given status line JSON with `rate_limits.five_hour` at 23.5 and no `seven_day`, when `statusline.cjs` runs in a temp project, then `.claude/usage.json` has those `five_hour` values and no `seven_day`, and stdout is `<model> · 5h 24%`. With no `rate_limits`, the file isn't written and stdout is `<model>`. With `not json` on stdin, or through `run.sh` with no Node, it exits 0 with empty stdout. Proof: `harness/usage-handoff.test.js`
- **AC-2:** Given `.claude/usage.json` with `five_hour` at 87, resetting in an hour, and a Limits row of 85, when `usage-watch.cjs` runs on `PostToolUse` or `UserPromptSubmit`, then stdout is hook JSON for that event whose `additionalContext` starts `usage-watch: 5-hour limit at 87%` and points at `AGENTS.md` Boundaries. A second run with the same `session_id` prints nothing, and another `session_id` is warned. At 84, after the reset, from a subagent, with no file or with a corrupt file, it prints nothing and exits 0. Proof: `harness/usage-handoff.test.js`
- **AC-3:** Given `.claude/settings.json`, `.gitignore` and `AGENTS.md`, when the test reads them, then `statusLine.command` runs `run.sh statusline`, `usage-watch` is registered on `UserPromptSubmit` and on `PostToolUse` for every tool, both JSON files are ignored, and Limits has a `Usage handoff threshold` row of 85. Proof: `harness/usage-handoff.test.js`
- **AC-4:** Given `AGENTS.md` and `docs/handoffs/_template.md`, when the test reads them, then Sessions says to update the handoff after every finished step and to hand off at the usage threshold, and the template's Next session has a `Now:` line that names the branch, uncommitted files, last check and next action. Proof: `harness/usage-handoff.test.js`
- **AC-5:** Given a handoff with `spec: none` and a Next session with a `Now:` line, when `checkHandoffs()` runs, then it returns `[]`. Without the `Now:` line it returns exactly `handoffs: docs/handoffs/<file>: spec: none needs a Now: line in Next session`. Handoffs with a spec are checked as before. Proof: `harness/usage-handoff.test.js`
- **AC-6:** Given a local session on a Pro or Max plan after slice 1 merges, with the Limits row set to `1` in an uncommitted edit, when the human sends a prompt that uses a tool, then the status line shows `5h n%`, `.claude/usage.json` exists, and the model reports the `usage-watch:` reminder and ends. Restore the row afterwards. Live procedure.
- **AC-7:** Given a temp repo with handoffs `a.md` (slice 2 `in progress`, `Now: run the AC-3 test`) and `b.md` (`spec: none`, `Now: re-run CI`), when `npm run handoffs` runs, then stdout has `open: docs/handoffs/a.md · slice 2 in progress · Now: run the AC-3 test` and `open: docs/handoffs/b.md · no slices · Now: re-run CI`, with exit 0. With no handoffs it prints `handoffs: nothing to pick up`. Proof: `harness/handoffs-cli.test.js`
- **AC-8:** Given a temp repo with a handoff whose spec is `implemented`, a local branch squash-merged into `origin/master`, a worktree under `.claude/worktrees/` on it, an unmerged branch and a local `master`, when `npm run handoffs` runs, then it prints the three `cleanup:` lines and none for the unmerged branch, the current branch or `master`. With nothing due it prints `handoffs: nothing to clean up`. Outside a git repo, or without `origin/master`, it exits 1 with one `handoffs:` line on stderr. Proof: `harness/handoffs-cli.test.js`
- **AC-9:** Given a handoff whose spec is `implemented`, and one whose spec is `superseded`, when `checkHandoffs()` runs, then it returns `handoffs: docs/handoffs/<file>: spec is implemented; delete this handoff`, and the same with `superseded`. The repo's own handoffs return `[]`, and step 6 of the workflow in `docs/specs/README.md` says to delete the handoff. Proof: `harness/usage-handoff.test.js`
- **AC-10:** Given `.claude/skills/resume/SKILL.md` and `AGENTS.md`, when the test reads them, then the skill's Steps name `npm run handoffs`, the `Now:` line and `git branch -d`, its Never section forbids `git branch -D`, deleting remote branches and reviewing a plan again, and `AGENTS.md` lists `resume` under Skills and `npm run handoffs` under Commands. Proof: `harness/usage-handoff.test.js`

## Slices

| #   | ACs                    | What ships                                                                                                                                   | Est. core lines |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-6 | Walking skeleton: the status line, the `usage-watch` hook, their settings and the Limits row (template PRs 111 and 114). Includes this spec. | 390             |
| 2   | AC-4, AC-5             | The Sessions rule, the `Now:` line and handoffs without a spec (template PR 112).                                                            | 160             |
| 3   | AC-7, AC-10            | The open list in `npm run handoffs`, and the `resume` skill (template PR 113).                                                               | 340             |
| 4   | AC-9                   | The check on finished handoffs, and the five of today deleted, about 260 of the lines (template PRs 119 and 121, and part of 124).           | 340             |
| 5   | AC-8                   | The `cleanup:` lines in `npm run handoffs` (the rest of template PR 124).                                                                    | 300             |

Size sign: slice 1 changes more than 4 files outside tests and docs, but the hook has nothing to read without the status line, and the status line alone changes nothing. Slice 4 is apart from slice 5 because the deletions would put one PR over the 600-line cap.

## Open questions

- **What happens to a handoff once its spec is finished?** Default: A. It changes one sentence that Sam approved in [session-per-slice](session-per-slice.md): "After the last slice the file stays as the record of the build."

  | Option                                                         | Basis          | Evidence                                                                                                                                 | Source                                                                                        |
  | -------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
  | **A. Delete it, and fail the check if it stays (recommended)** | data, judgment | 5 of the 6 handoffs here belong to an `implemented` spec, so most of the folder is finished work. Git history and the PRs keep the text. | `grep -l "^status: implemented" $(grep -h "^spec:" docs/handoffs/[a-z]*.md \| cut -d" " -f2)` |
  | B. Keep it, and leave it out of the open list                  | judgment       | Nothing is lost from the folder, but it grows with every spec, and old lessons read like current ones.                                   |                                                                                               |

## Decisions

- 2026-12-26: Drafted from the template's spec. Differences: five slices instead of four, `master` and npm, `.cjs` hooks, a 10 s hook timeout like the other quick hooks, and the subagent and no-Node cases are written into the criteria.
- 2026-12-26: Carried over from the template, where Sam chose them on 2026-12-17 and 2026-12-26: a threshold of 85%; one warning per session and window; both hook events; a branch counts as merged when merging it would change nothing; `resume` asks before it removes a worktree or a branch, and never runs `git branch -D`. The project's status line replaces a personal one in this repo; `docs/setup.md` says how to keep your own.
- 2026-12-26: This spec amends two criteria: `hooks` AC-1 goes from seven hooks to eight, and `skills` AC-1 from eight skills to nine. It is recorded only here, because a slice's PR may touch one spec.
- 2026-12-26: Approved by Sam with the default: a finished handoff is deleted. This replaces the sentence in `session-per-slice` that kept it.
- 2026-12-26: The same counts change where other specs repeat them: seven hooks in `guardrails` AC-6 and `pre-push-review` AC-4, and eight skills in `learning-loop` AC-10, `grill-me` AC-1 and `template-sync` AC-6.
- 2026-12-26: Sam agreed to change `session-per-slice` AC-1 in slice 4: that spec's own handoff no longer has to exist, so it can be deleted once the spec is `implemented`.

## Dependencies

- [session-per-slice](session-per-slice.md): handoff files and `checkHandoffs()`. Built.
- [hooks](hooks.md) and [skills](skills.md): the launcher and the skill sections. Built.
- [cross-pr-conflicts](cross-pr-conflicts.md): `scripts/merge-tree.mjs`, used by slice 5. Built.

## Results

- **AC-6, 2027-01-01: passed.** Run on Sam's machine, at his request, by an agent in an interactive Claude Code 2.1.358 session on a Max plan, with Node 26. It used a temporary worktree of `c620030` with the Limits row set to `1`, removed afterwards.
  - The status line showed only the model at first, then `5h n% · 7d n%` once the first prompt was answered. `.claude/usage.json` didn't exist before that prompt and held both windows after it.
  - On the first prompt, which made it read two files, Claude reported that the `usage-watch` hook had fired for both limits, with their reset times, said there was no handoff to write because no spec was being built, and stopped. The reminder wasn't repeated. Updating a handoff was therefore not seen.
  - `stop-check` then blocked the stop once, because `npm run check` failed in the uncommitted worktree: the row was `1` instead of 85, and Claude said the `after-edit` test didn't find Prettier and ESLint there (it had no `npm install`).
