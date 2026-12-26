---
status: approved
phase: harness
packages: [root]
---

# refactor-step: clean up the code once the tests pass, before the review

## Problem

The build order has red (`test-writer`) and green (`implementer`), but no refactor step. The `implementer` stops when `npm run check` passes, and the `reviewer` is read-only and checks the change against the spec. So repeated code, needless complexity and wasted work reach the PR. The maintainer wants one step whose only job is to make finished code cleaner and more efficient while the tests keep passing. Ported from slice 1 of the template's `refactor-step` spec (`sam-bush-projects/ai-bootstrap`).

## Scope

In:

- A fifth build agent, `refactorer`, which `implement-spec` runs once per slice, after the `implementer` and before the `reviewer`.
- Its edit limits in the `agent-scope` hook, its `AGENTS.md` Limits row and its place in the Subagents section.
- A way for the session to undo a refactor that fails.

Out:

- A command that proves no test changed and undoes a failed refactor, and a `Refactor:` line in the PR body → a later port, once the template has built them (its slice 2).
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

## Acceptance criteria

- **AC-1:** Given `.claude/agents/` and `AGENTS.md`, when the harness tests run, then exactly five agent files exist; `refactorer.md` has the tools Read, Grep, Glob, Bash, Edit and Write, model `sonnet` and `maxTurns` 30, equal to its Limits row; and the Subagents section lists the five agents in the order above. Proof: `harness/refactor-step.test.js`
- **AC-2:** Given `refactorer.md`, when the test reads it, then its Inputs name the spec path, the slice and the base ref and say it gets no plan; its Steps start from a passing `npm run check`, name reuse, simplification, efficiency and level, and undo a change that turns a test red; and its Never forbids editing tests, fixtures, specs and acceptance criteria, changing behaviour, adding a dependency, and touching `backend/db/` or files outside the slice's diff. Proof: `harness/refactor-step.test.js`
- **AC-3:** Given the `agent-scope` hook, when the `refactorer` edits `frontend/src/App.tsx` or `scripts/check.mjs`, then it exits 0; when it edits a test, a file in `test-support/`, a spec, `package.json`, `frontend/package.json`, `package-lock.json` or `backend/db/seed.sql`, then it exits 2 and stderr names the `refactorer` and the path. Proof: `harness/refactor-step.test.js`
- **AC-4:** Given `implement-spec`, when the test reads it, then it runs the five agents in order, and the `refactorer` once per slice with only the spec path, the slice and the base ref; it skips the step when no source changed; it saves the files before the step, and compares them and runs `npm run check` after it; and it undoes a failed refactor and goes on to the review. Proof: `harness/refactor-step.test.js`
- **AC-5:** After merge, build the next slice that changes source with `/implement-spec`. Expected: the `refactorer` runs between the `implementer` and the `reviewer`, `npm run check` passes after it, and the review covers the refactored code. The session records here what the `refactorer` changed. Live procedure.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                          | What ships                                                                                                                | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the `refactorer` agent, its hook limits, its place in `implement-spec` and `AGENTS.md`, with this spec. | 390             |

One slice, because an agent that no skill runs is no use on its own. It shows no size sign.

## Open questions

- Which model does the `refactorer` use? Default: `sonnet`, as Sam chose in the template. The files are fixed, the tests catch most broken behaviour, and the `reviewer` (`opus`) reads the result.
- May it edit `backend/db/`? Default: no. `npm run check` doesn't test that SQL, and merging loads it into the live database.
- May this change the `subagents` AC-1 test from four agents to five? Default: yes. It is recorded under Decisions here, not in `subagents.md`, because a PR may touch only one spec.

## Decisions

- 2026-12-25: Approved by Sam with every default: `sonnet`, no edits to `backend/db/`, and the `subagents` AC-1 test goes from four agents to five, recorded here because a PR may touch only one spec.

## Dependencies

- `subagents`, `guardrails` (the `agent-scope` hook), `vertical-slices` and `pre-push-review`: all merged.
- `review-verdicts` (merged): this change edits a guard hook, so `open-pr` runs `/security-review` before the push.
- `AGENTS.md` has 199 lines and the limit is under 200, so this adds no net line: the `refactorer` shares the `reviewer`'s Limits row, and two Subagents bullets become one.

## Results

Live-procedure results, recorded after merge, with the date and environment.
