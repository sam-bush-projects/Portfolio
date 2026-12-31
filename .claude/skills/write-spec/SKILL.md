---
name: write-spec
description: Use when a feature, fix or harness layer needs a spec before any code. Drafts docs/specs/<slug>.md from the template, adds the index row, and asks a human to approve.
---

# Write a spec

## Read first

- `docs/specs/README.md`: the workflow, acceptance-criteria rules and index.
- `docs/specs/_template.md`: the sections every spec has.
- `AGENTS.md` (in context), and the `AGENTS.md` of each package the work touches.
- `docs/evidence.md`: the basis labels, valid sources and the options table for open questions.
- `docs/testing.md`: the test tiers a criterion can be proved in.
- One recent spec as an example, such as `docs/specs/subagents.md`.

## Steps

1. Pick a short kebab-case slug. Check `docs/specs/` has no spec for it already; if one exists, update that instead. Look in `docs/briefs/` for a brief on the topic and use it only when it says `status: agreed`, and don't ask again what it settles. With no agreed brief, work from the request unless it is a new idea.
   - A new idea is something that doesn't exist yet, such as a new page, feature or harness layer, that no agreed brief, spec or dated decision describes.
   - These are not new ideas: a fix, a change to something an existing spec covers, a template port, or a retro lesson.
   - When you can't tell, treat the request as a new idea.
   - For a new idea, say in one line that you start with a few questions, then run `grill-me` before you create the spec file.
   - When the brief is agreed, carry on from it here.
   - Only the person can skip the interview, by saying so. After a skip, work from the request, and each guess you make becomes an open question.
2. Copy `docs/specs/_template.md` to `docs/specs/<slug>.md`. Set the frontmatter to `status: draft`, the `phase` (`harness` or `feature`) and the `packages` it touches. Set `evidence-date` to the day the sources were read.
3. If the feature uses an outside service or site, read its terms and limits first, and design within them: one approved criterion in another repo saved results that the service's terms ban saving. Then fill every section:
   - **Problem**: what is wrong or missing today, and who it affects.
   - **Scope**: In, and Out with where each excluded item goes instead.
   - **Behaviour**: concrete names, routes, commands and values.
   - **Acceptance criteria**: `AC-1` to `AC-n`, each Given / When / Then with an observable value, failure paths included, each ending in `Proof: <test file>` or `Live procedure`. Pick the lowest test tier that proves it.
   - **Open questions**: each with the default used unless a human decides otherwise. Under each, show the options in the table from `docs/evidence.md`, with the default marked `(recommended)`.
   - **Dependencies** and an empty **Results**.

   With an agreed brief, copy its decisions into **Decisions**. Turn each of its assumptions into an open question with that assumption as the default. Link the brief under **Dependencies**. The brief is staged with the spec in slice 1's PR.

4. Group the criteria into slices and fill the `## Slices` table: one slice per PR. Slice 1 is the walking skeleton, the thinnest path that touches every part the spec needs. Keep each slice within the `AGENTS.md` Limits (core lines and criteria). The estimate includes tests, because `npm run slice:size` counts them: expect the tests to be as long as the source or longer. Then list each AC by name (`AC-1, AC-2`), never as a range. Check each slice for the size signs; split or merge one that shows a sign, or say under the table why it stays. See Slice rules in `docs/specs/README.md`.
5. Add a row to the index table in `docs/specs/README.md`, in slug order, on one line with no padding: spec link, phase, packages, `draft`.
6. Run `npm run check`. The harness tests check the frontmatter, the index row, the criteria format, the Slices table and the options tables (`docs/evidence.md`).
7. Ask the human to approve. Show the criteria, the Slices table and each open question with its options table and default. When the recommended option is `judgment` only, say `No data, guide or survey behind this; it is judgment.` On approval, set `status: approved` in the frontmatter and the index, and add a dated line to Decisions saying who approved it.

## Never

- Set `status: approved` or `implemented` without a human's explicit approval in this conversation.
- Renumber criteria. A dropped criterion is struck through, not reused.
- Edit the acceptance criteria of an `approved` or `implemented` spec without the human agreeing.
- Write tests or code before the spec is `approved`.

## Stop and report if

- A request that is not a new idea is too vague to write observable criteria: suggest `grill-me` once, and otherwise ask the questions instead of guessing.
- The work conflicts with the Boundaries or Dependency rules in `AGENTS.md`.
- An existing spec already covers the work.
- A slice is over a limit in `AGENTS.md` and can't be split.

## Report

```
Spec: docs/specs/<slug>.md (draft)
Criteria: AC-1 … AC-n (n proved by tests, m live procedures)
Slices: <n — ACs, est. core lines for each>
Open questions: <question — its options table — default; add `No data, guide or survey behind this; it is judgment.` when the recommended option is `judgment` only>
Commands run: npm run check → <result>
Risks: <human setup the work will need (secrets, labels, settings), with the exact commands the human runs, or "none">
```
