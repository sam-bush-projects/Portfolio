---
status: implemented
phase: harness
packages: [root]
---

# refactor-step: clean up the code once the tests pass, before the review

## Problem

The build order has red (`test-writer`) and green (`implementer`), but no refactor step. The `implementer` stops when `npm run check` passes, and the `reviewer` is read-only and checks the change against the spec. So repeated code, needless complexity and wasted work reach the PR. The maintainer wants one step whose only job is to make finished code cleaner and more efficient while the tests keep passing. Ported from the template's `refactor-step` spec (`sam-bush-projects/ai-bootstrap`).

In slice 1 the session copies the slice's files by hand to spot a changed test and to undo a failed refactor. That is easy to get wrong, and `agent-scope` doesn't see a subagent's shell writes. Slices 2 and 3 replace the copy with a command.

## Scope

In:

- A fifth build agent, `refactorer`, which `implement-spec` runs once per slice, after the `implementer` and before the `reviewer`.
- Its edit limits in the `agent-scope` hook, its `AGENTS.md` Limits row and its place in the Subagents section.
- A way for the session to undo a refactor that fails.
- `npm run refactor:check`: proves that a refactor changed no protected file, and undoes a failed one.
- A `Refactor:` line in the PR body, so a retro can judge whether the step pays off.

Out:

- Finding bugs → the `reviewer`. Finding security problems → `/security-review` ([review-verdicts](review-verdicts.md)).
- Cleaning up code the slice didn't change → its own spec and PR. The `refactorer` reports it as a follow-up.
- Refactoring tests → not planned. They prove that behaviour didn't change, so they stay fixed during the step.
- A table of agent models → not ported. Portfolio sets each agent's model in its own file.

## Behaviour

### Order

`planner` → (the plan is approved) → `test-writer` → `implementer` → **`refactorer`** → `reviewer`.

The review comes last, so it covers the final code, and `review-gate` allows the push of exactly that tree.

### The `refactorer`

`.claude/agents/refactorer.md`: tools Read, Grep, Glob, Bash, Edit and Write, model `sonnet`, `maxTurns` 30.

- **Gets:** the spec path, the slice and the base ref. It gets no plan and no `implementer` report, so it reads the code fresh.
- **Starts** only when `npm run check` passes. Otherwise it changes nothing and says so.
- **Looks for** four things in the slice's diff, new files included:
  - reuse: new code that repeats a helper the repo already has;
  - simplification: dead code, copy-paste, deep nesting, state that can be derived;
  - efficiency: repeated work, reads or renders, and slow work on a path that runs often;
  - level: a special case where a small change to the underlying code is simpler.
- **Changes** only source files already in the slice's diff. An improvement that needs another file is a follow-up.
- **Keeps behaviour the same:** rendered pages, API responses, output, error messages, exit codes, exported names and the order of side effects.
- **Works in small steps:** one change, then the tests near it. It undoes a change that turns a test red and doesn't patch it. It ends with `npm run check`, and `npm run build` for frontend changes.
- **Never** edits tests, fixtures, specs or acceptance criteria, touches `backend/db/`, adds a dependency, or commits.
- **May change nothing.** Each change names the cost it removes; a matter of taste is not a change.

### `agent-scope`

For the `refactorer`, the hook denies edits to tests, fixtures and `docs/specs/` (as for the `implementer`), and also to every `package.json`, `package-lock.json` and `backend/db/`, whose SQL loads into the live database and which `npm run check` doesn't test. The template has no such hook; there the limit is only text. A subagent's shell commands still aren't covered, so the session compares the files itself.

### `implement-spec`

- The step runs once per slice, and not again after review fixes, so the limit of 2 review rounds stays.
- It is skipped when the slice changes no source file (only docs or configuration text). The session says so.
- Before it, the session copies the slice's changed and new files to a temporary folder and saves `git status --short -uall`, because nothing is committed yet.
- After it, the session compares both and runs `npm run check` itself.
- If the check fails, a test, fixture or spec changed, a file outside the slice changed, or the agent hit its `maxTurns`, the session undoes the refactor and goes on to the review with the `implementer`'s code. A failed refactor never blocks a slice.
- From slice 2, `npm run refactor:check -- --start` and `npm run refactor:check -- <tree>` run before and after the step, and a changed protected file counts as a failure. From slice 3, `--undo <tree>` replaces the copied files.
- The session still compares `git status --short -uall` itself: the command doesn't report a source file outside the slice.

### `npm run refactor:check`

`scripts/refactor-check.mjs`, Node built-ins only. A snapshot is the git tree hash of the working tree, untracked files included. Taking one changes neither the files nor the index.

- `--start` prints the hash of the snapshot.
- `<tree>` compares that snapshot with the files now:
  - no protected file changed: prints `refactor-check: <n> files changed, +<a> -<d>` and exits 0;
  - a protected file was changed, added or deleted: prints `refactor-check: protected file changed: <path>` for each and exits 1;
  - an unknown hash, wrong arguments or a git error: prints one `refactor-check:` line on stderr and exits 2.
- `--undo <tree>` (slice 3) puts the files back to that snapshot: it restores changed and deleted files, removes added ones, leaves staged work and ignored files alone, and prints `refactor-check: restored <n> files`. If it can't restore a file, it names it on stderr and exits 2.

**Protected files** are what `agent-scope` denies the `refactorer`: tests, `backend/test-int/`, `playwright/`, `test-support/`, `docs/specs/`, every `package.json` and `package-lock.json`, and `backend/db/`. The hook and the command read one shared list, so they can't drift apart.

**Blind spot:** a file that git ignores is in no snapshot, so a change to it isn't reported.

### PR body

One line under Commands run (slice 3): `Refactor: <n> changes`, `Refactor: nothing to change`, `Refactor: undone (<reason>)` or `Refactor: skipped (no source changed)`. A PR that didn't use `implement-spec` leaves the line out.

## Acceptance criteria

- **AC-1:** Given `.claude/agents/` and `AGENTS.md`, when the harness tests run, then exactly five agent files exist; `refactorer.md` has the tools Read, Grep, Glob, Bash, Edit and Write, model `sonnet` and `maxTurns` 30, equal to its Limits row; and the Subagents section lists the five agents in the order above. Proof: `harness/refactor-step.test.js`
- **AC-2:** Given `refactorer.md`, when the test reads it, then its Inputs name the spec path, the slice and the base ref and say it gets no plan; its Steps start from a passing `npm run check`, name reuse, simplification, efficiency and level, and undo a change that turns a test red; and its Never forbids editing tests, fixtures, specs and acceptance criteria, changing behaviour, adding a dependency, and touching `backend/db/` or files outside the slice's diff. Proof: `harness/refactor-step.test.js`
- **AC-3:** Given the `agent-scope` hook, when the `refactorer` edits `frontend/src/App.tsx` or `scripts/check.mjs`, then it exits 0; when it edits a test, a file in `test-support/`, a spec, `package.json`, `frontend/package.json`, `package-lock.json` or `backend/db/seed.sql`, then it exits 2 and stderr names the `refactorer` and the path. Proof: `harness/refactor-step.test.js`
- **AC-4:** Given `implement-spec`, when the test reads it, then it runs the five agents in order, and the `refactorer` once per slice with only the spec path, the slice and the base ref; it skips the step when no source changed; it saves the files before the step, and compares them and runs `npm run check` after it; and it undoes a failed refactor and goes on to the review. Proof: `harness/refactor-step.test.js`
- **AC-5:** After merge, build the next slice that changes source with `/implement-spec`. Expected: the `refactorer` runs between the `implementer` and the `reviewer`, `npm run check` passes after it, and the review covers the refactored code. The session records here what the `refactorer` changed. Live procedure.
- **AC-6:** Given a temporary git repo with uncommitted and untracked files, when `--start` runs, then it prints a tree hash and `git status` is unchanged; after one source file is edited, `<tree>` prints `refactor-check: 1 files changed, +<a> -<d>` and exits 0. Proof: `harness/refactor-check.test.js`
- **AC-7:** Given the same repo, when a file of each protected kind is changed, added or deleted after `--start`, then `<tree>` prints a `protected file changed` line for each and exits 1; with an unknown hash, wrong arguments or outside a git repo, it exits 2; and `agent-scope` denies the `refactorer` the same paths. Proof: `harness/refactor-check.test.js`
- **AC-8:** Given `implement-spec`, when the test reads it, then it runs `refactor:check` with `--start` before the `refactorer` and with the hash after it, and a non-zero exit undoes the refactor. Proof: `harness/refactor-step.test.js`
- **AC-9:** Given a source file changed, one deleted and one added after `--start`, when `--undo <tree>` runs, then a new `--start` prints the same hash, work that was uncommitted before is still there, and staged and ignored files are untouched; when a file can't be restored, it exits 2 and names the file. Proof: `harness/refactor-check.test.js`
- **AC-10:** Given `implement-spec`, `open-pr` and the PR template, when the test reads them, then `implement-spec` undoes a failed refactor with `--undo` and no longer copies files, and the other two have the `Refactor:` line under Commands run. Proof: `harness/refactor-step.test.js`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                          | What ships                                                                                                                | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the `refactorer` agent, its hook limits, its place in `implement-spec` and `AGENTS.md`, with this spec. | 390             |
| 2   | AC-6, AC-7, AC-8             | `refactor:check` proves that a refactor changed no protected file, and `implement-spec` runs it.                          | 390             |
| 3   | AC-9, AC-10                  | `refactor:check --undo` replaces the hand copy, and PRs get the `Refactor:` line.                                         | 290             |

The template shipped slices 2 and 3 as one PR of about 600 changed lines. Here the shared list and the change to this spec come on top, which could pass the hard cap of 600, so they are two PRs.

## Open questions

- Which model does the `refactorer` use? Default: `sonnet`, as Sam chose in the template. The files are fixed, the tests catch most broken behaviour, and the `reviewer` (`opus`) reads the result.
- May it edit `backend/db/`? Default: no. `npm run check` doesn't test that SQL, and merging loads it into the live database.
- May this change the `subagents` AC-1 test from four agents to five? Default: yes. It is recorded under Decisions here, not in `subagents.md`, because a PR may touch only one spec.
- May the AC-4 test change? Default: yes. Its criterion stays as it is, but the test looks for the words "copy" and "compare", which slices 2 and 3 replace with the command.
- Does slice 2 count as the live run for AC-5? Default: yes. It is the first slice since slice 1 that changes source, so its session records the result in this spec, in the same PR.

## Decisions

- 2026-12-25: Approved by Sam with every default: `sonnet`, no edits to `backend/db/`, and the `subagents` AC-1 test goes from four agents to five, recorded here because a PR may touch only one spec.
- 2026-12-26: Sam approved slices 2 and 3 (AC-6 to AC-10), ported from the template's slice 2, with their defaults.

## Dependencies

- `subagents`, `guardrails` (the `agent-scope` hook), `vertical-slices` and `pre-push-review`: all merged.
- `review-verdicts` (merged): this change edits a guard hook, so `open-pr` runs `/security-review` before the push.
- `AGENTS.md` has 199 lines and the limit is under 200, so this adds no net line: the `refactorer` shares the `reviewer`'s Limits row, and two Subagents bullets become one.

## Results

Live-procedure results, recorded after merge, with the date and environment.

- **AC-5, 2026-12-26: passed**, in a cloud thread on `master` at `862aeab`, building slice 2 with the `implement-spec` steps.
  - **Order:** `planner`, `test-writer`, `implementer`, `refactorer`, then `reviewer` on the refactored code.
  - **Change it made:** one, in `scripts/refactor-check.mjs`: it ran `git diff-tree` twice on the same two trees and now runs it once. Output and exit codes are the same.
  - **Checks after it:** `npm run refactor:check -- <tree>` printed `refactor-check: 1 files changed, +14 -9` and exited 0, `git status --short -uall` was unchanged, and `npm run check` passed.
  - **Not covered:** cloud threads that start outside the repo don't load its hooks, so `agent-scope` was not active; the command and the diff showed that no protected file changed.
