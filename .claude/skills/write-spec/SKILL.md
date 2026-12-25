---
name: write-spec
description: Use when a feature, fix or harness layer needs a spec before any code. Drafts docs/specs/<slug>.md from the template, adds the index row, and asks a human to approve.
---

# Write a spec

## Read first

- `docs/specs/README.md`: the workflow, acceptance-criteria rules and index.
- `docs/specs/_template.md`: the sections every spec has.
- `AGENTS.md` (in context), and the `AGENTS.md` of each package the work touches.
- `docs/testing.md`: the test tiers a criterion can be proved in.
- One recent spec as an example, such as `docs/specs/subagents.md`.

## Steps

1. Pick a short kebab-case slug. Check `docs/specs/` has no spec for it already; if one exists, update that instead. Look in `docs/briefs/` for a brief on the topic and use it only when it says `status: agreed`, and don't ask again what it settles. With no agreed brief, work from the request.
2. Copy `docs/specs/_template.md` to `docs/specs/<slug>.md`. Set the frontmatter to `status: draft`, the `phase` (`harness` or `feature`) and the `packages` it touches.
3. Fill every section:
   - **Problem**: what is wrong or missing today, and who it affects.
   - **Scope**: In, and Out with where each excluded item goes instead.
   - **Behaviour**: concrete names, routes, commands and values.
   - **Acceptance criteria**: `AC-1` to `AC-n`, each Given / When / Then with an observable value, failure paths included, each ending in `Proof: <test file>` or `Live procedure`. Pick the lowest test tier that proves it.
   - **Open questions**: each with the default used unless a human decides otherwise.
   - **Dependencies** and an empty **Results**.

   With an agreed brief, copy its decisions into **Decisions**. Turn each of its assumptions into an open question with that assumption as the default. Link the brief under **Dependencies**. The brief is staged with the spec in slice 1's PR.

4. Group the criteria into slices and fill the `## Slices` table: one slice per PR. Slice 1 is the walking skeleton, the thinnest path that touches every part the spec needs. Keep each slice within the `AGENTS.md` Limits (core lines and criteria), and list each AC by name (`AC-1, AC-2`), never as a range. Check each slice for the size signs; split or merge one that shows a sign, or say under the table why it stays. See Slice rules in `docs/specs/README.md`.
5. Add a row to the index table in `docs/specs/README.md`, in slug order, on one line with no padding: spec link, phase, packages, `draft`.
6. Run `npm run check`. The harness tests check the frontmatter, the index row, the criteria format and the Slices table.
7. Ask the human to approve. Show the criteria, the Slices table and each open question with its default. On approval, set `status: approved` in the frontmatter and the index, and add a dated line to Decisions saying who approved it.

## Never

- Set `status: approved` or `implemented` without a human's explicit approval in this conversation.
- Renumber criteria. A dropped criterion is struck through, not reused.
- Edit the acceptance criteria of an `approved` or `implemented` spec without the human agreeing.
- Write tests or code before the spec is `approved`.

## Stop and report if

- The request is too vague to write observable criteria: suggest `grill-me` once, and otherwise ask the questions instead of guessing.
- The work conflicts with the Boundaries or Dependency rules in `AGENTS.md`.
- An existing spec already covers the work.
- A slice is over a limit in `AGENTS.md` and can't be split.

## Report

```
Spec: docs/specs/<slug>.md (draft)
Criteria: AC-1 … AC-n (n proved by tests, m live procedures)
Slices: <n — ACs, est. core lines for each>
Open questions: <question — default>
Commands run: npm run check → <result>
Risks: <human setup the work will need (secrets, labels, settings), with the exact commands the human runs, or "none">
```
