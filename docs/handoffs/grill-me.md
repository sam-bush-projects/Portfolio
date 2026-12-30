---
spec: docs/specs/grill-me.md
---

# grill-me: handoff

This repository is public: no secrets, addresses or account IDs here.

## Plan

### Slice 2

Reviewed 2026-12-30 by the main session. A port of ai-bootstrap PR 152. AC-6, AC-7 and AC-8 are unit tests in `harness/grill-me.test.js`; AC-9 is live, after merge.

- **`write-spec`** (AC-6): step 1 ends with "With no agreed brief, work from the request unless it is a new idea." (AC-4 needs both phrases in one sentence), then sub-bullets: what a new idea is ("such as a new page, feature or harness layer"); the four kinds that are not, on one line; when you can't tell, it is a new idea; say in one line that you start with a few questions, then run `grill-me` before you create the spec file; carry on here once the brief is agreed; only the person can skip, and then each guess becomes an open question. The first Stop bullet keeps "suggest `grill-me` once" for a vague request that is not a new idea (AC-4). Don't renumber the steps.
- **`grill-me`** (AC-7): the description still starts with "Use when" and names a human who brings a new idea. Step 2: even when the idea is clear, restate it, ask one short round and still ask the final question in step 9. Step 7: when the person skips the interview, write no brief and go to `write-spec`. Step 10 stays. Step 11: when `write-spec` started the interview, or the person described a new idea without naming a skill, go back to `write-spec` in the same checkout with the agreed brief, without asking whether to go on; otherwise offer it, as before.
- **Docs:** the `AGENTS.md` row (AC-8, within 18,000 bytes), the index row, the spec's Results, and `docs/template-sync.md`: row 152 `pending`, row 150 finished with its port (350).
- **Not ported:** the template's test that `write-spec` never suggests `grill-me` once (AC-4 here keeps that), and its README and bootstrap prompt changes.
- **Trap:** the tests match one sentence at a time and split on semicolons and newlines, so keep each rule in one sentence on one line.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-sod6kb | #245 |
| 2   | in review | claude/project-thread-x0r056 |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-9 of docs/specs/grill-me.md`, in a new session from the latest `master`, after slice 2 merges and a human has described a new idea. No slice is left to build.

Now: branch claude/project-thread-x0r056, uncommitted none, last `npm run check` passed, next action: mark slice 2 merged, record the AC-9 result, set the spec to `implemented`, update its index row and delete this handoff.

Read: AC-9 and Results in the spec.

Lessons: `harness/grill-me.test.js` checks skill text one sentence at a time, so keep each rule in one sentence on one line.
