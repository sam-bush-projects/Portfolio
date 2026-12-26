---
status: implemented
phase: harness
packages: [root]
evidence-date: 2026-12-26
---

# evidence-based-recommendations: say what every recommendation rests on

## Problem

Specs and plans here ask the owner to pick between options, each with a default the agent recommends. Nothing asks the agent to say what that default rests on. The owner can't tell a choice backed by this repo's own numbers or an official guide from one that is only the model's judgment, or from a "trend" it remembers from training. Reviewer findings and retro lessons have the same gap: a finding doesn't name the rule behind it, and a lesson doesn't say how the next retro can tell whether it worked. Ported from the template's spec of the same name (`sam-bush-projects/ai-bootstrap` PRs 115, 116 and 117).

## Scope

In:

- `docs/evidence.md`: four basis labels, what counts as a source for each, the options table, and an age limit for trends.
- The spec template: the options table under Open questions, and `evidence-date` in the frontmatter.
- `checkSpecEvidence()` in `npm run check`: fails a new spec whose open questions lack the table, a known label, a source or a fresh trend date.
- `write-spec`, `implement-spec` and `planner` show choices in that table, and say so when a recommendation is judgment only.
- `reviewer` names the basis of each blocking and should-fix finding, and checks the sources of new options.
- `retro`: each lesson names the `retro:collect` column it should move, and the next retro compares it.
- `AGENTS.md`: a pointer to `docs/evidence.md` in Conventions, and a `Trend source max age` row in Limits.

Out:

- Rewriting the open questions of older specs: not planned. They are decided, and stay exempt by name until they are next changed.
- Checking that a link loads or says what the row claims: not in `npm run check`, which reaches no live service. The author opens each link before citing it; the reviewer can't open links.
- Options offered in chat, outside a spec or plan: only the skill text covers them.
- `grill-me` briefs: unchanged. A brief's assumption gets its table when `write-spec` turns it into an open question.
- Raising the size limits of `AGENTS.md`: not planned (Behaviour, last part).

## Behaviour

### Basis labels (`docs/evidence.md`)

Each option has one or more labels, separated by commas:

| Label      | Means                                                 | A valid source                                                                            |
| ---------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `data`     | Measured in this repo or its GitHub history.          | A command in backticks that reproduces it, or a repo path with a line, in backticks.      |
| `practice` | An official guide or named standard for the tool.     | An `https://` link to the vendor's docs or the standard. Not a blog post or forum answer. |
| `trend`    | Where the industry is moving: survey, radar, report.  | An `https://` link and the source's date (`YYYY-MM`).                                     |
| `judgment` | The agent's reasoning, with no data, guide or survey. | None. The Evidence cell gives the reasoning.                                              |

- Cite only what was read. Never give a source or a date from memory.
- When the recommended option is `judgment` only, the ask says: `No data, guide or survey behind this; it is judgment.`
- `evidence-date` is the day the sources were read. A `trend` source may be at most `Trend source max age` months (12) older than it. Ages are compared with that date, not today, so the check gives the same answer on any day.

### Options table

Each open question is a bullet at the start of a line, then a table with the columns `Option`, `Basis`, `Evidence` and `Source`. Exactly one row is marked `(recommended)`, and it is the bullet's default. The Open questions below show the format. A spec with none writes `None open.`, with or without a bullet.

### Checker

`checkSpecEvidence(specsDir, agentsMd)` in `harness/spec-evidence.js` reads every spec not in `LEGACY_NO_EVIDENCE`. It returns:

- `<slug>: frontmatter has no evidence-date`
- `<slug>: open question <n> has no options table`
- `<slug>: open question <n> needs exactly one (recommended) row, found <k>`
- `<slug>: open question <n> row "<option>" has unknown basis "<label>"`
- `<slug>: open question <n> row "<option>" (<label>) has no source`
- `<slug>: open question <n> row "<option>" trend source dated <YYYY-MM> is older than <m> months before evidence-date`

A spec with no open questions passes, with or without `evidence-date`. Questions written in another form (numbered, or plain text that doesn't start with "None") fail instead of passing unchecked. With several dates in a trend source, the oldest counts. A `\|` in a cell is a pipe, not a cell border.

### Changes from the template's version

- The checker is its own CommonJS file in `harness/`, next to `spec-slices.js`, and uses the readers in `helpers.js`.
- `- None open.` counts as no questions, because seven specs here write it that way.
- The exempt list holds this repo's own specs (second open question).
- `Basis:` goes at the end of the finding's own line in the `reviewer` report. The `Blocking:`, `Should-fix:` and `Nit:` lines stay as they are, because the `review-record` hook reads them.
- Retros here are monthly, so a lesson's value is this month's.

### Room in `AGENTS.md`

`AGENTS.md` is 17,830 bytes and 199 lines, against limits of 18,000 bytes and fewer than 200 lines. Slice 1 makes room by joining or shortening lines that repeat each other. It drops no rule and leaves both limits as they are. If that can't be done, it stops and asks.

## Acceptance criteria

The numbers match the template's.

- **AC-1:** Given a fixture spec with an open question and no options table, when `checkSpecEvidence()` runs, then it returns `<slug>: open question 1 has no options table`. Given the same spec with a valid table, or a spec that says `None open.` with or without a bullet, then it returns no errors. Given a numbered question, then it returns the same error as the first case. On this repo's own specs, this one included, it returns no errors. Proof: `harness/evidence.test.js`
- **AC-2:** Given fixture specs with zero and with two `(recommended)` rows, an unknown basis `opinion`, a `practice` row with no link, a `data` row with no backtick span, a `trend` row with no date, and no `evidence-date`, when the checker runs, then each returns its error from Behaviour, naming the question number and row. Proof: `harness/evidence.test.js`
- **AC-3:** Given a `trend` row dated 13 months before `evidence-date` and a `Trend source max age` row of 12 in Limits, when the checker runs, then it returns the trend-age error. A row dated 12 months before passes. With no such Limits row it returns only `evidence: AGENTS.md Limits has no "Trend source max age" row`. Proof: `harness/evidence.test.js`
- **AC-4:** Given `docs/evidence.md`, `docs/specs/_template.md` and `AGENTS.md`, when the test reads them, then the evidence doc defines the four labels, the template's frontmatter has `evidence-date` and its Open questions section has the header `| Option | Basis | Evidence | Source |`, and `AGENTS.md` Conventions links `docs/evidence.md`. Proof: `harness/evidence.test.js`
- **AC-5:** Given `write-spec`, `implement-spec` and `planner`, when the test reads them, then each says to show options in the table from `docs/evidence.md` and to say `it is judgment` when the recommended option is `judgment` only, and the planner's report has the table header under its questions. Proof: `harness/evidence.test.js`
- **AC-6:** Given `reviewer`, when the test reads it, then its report has `Basis:` on the blocking and the should-fix line, and its steps report as should-fix a new spec option whose source is missing, a trend older than the Limits row, and a default that isn't the `(recommended)` row. Proof: `harness/evidence.test.js`
- **AC-7:** Given the `retro` skill and `docs/retros/_template.md`, when the test reads them, then each lesson names the `retro:collect` column it should move, or `no column measures this`, and its value this month, and the retro's steps and Data section compare it with the previous retro's value. Proof: `harness/evidence.test.js`

## Slices

One slice per template PR, as `port-template` asks. This spec and its build plan merge first, in a docs-only PR, so that slice 1 stays within the target.

| #   | ACs                    | What ships                                                                                                                                                                    | Est. core lines |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: `docs/evidence.md`, the template's options table, and `checkSpecEvidence()` in `npm run check` with its exempt list, Limits row and Conventions line (115). | 390             |
| 2   | AC-5, AC-6             | The ask: `write-spec`, `implement-spec`, `planner` and `reviewer` name the basis of what they recommend or report (116).                                                      | 110             |
| 3   | AC-7                   | The loop: a retro lesson names a measure, and the next retro checks whether it moved (117).                                                                                   | 80              |

## Open questions

- **Which specs does the check cover?** Default: A.

  | Option                                   | Basis          | Evidence                                                                                                                                                                              | Source                                      |
  | ---------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
  | **A. Every new spec (recommended)**      | data, judgment | 14 of the 34 specs that list questions are about the site itself (`phase: feature`). A choice of taste, such as a page's look, can say `judgment` and needs no source, so it's cheap. | `grep -l "^phase: feature" docs/specs/*.md` |
  | B. Only harness specs (`phase: harness`) | judgment       | Less to write for a site feature, but its defaults would still come with no reason given.                                                                                             |                                             |

- **What happens to the older specs?** Default: A.

  | Option                                                      | Basis    | Evidence                                                                                                                       | Source                                                                                            |
  | ----------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
  | **A. Exempt the 34 that would fail, by name (recommended)** | data     | Besides the template, 34 specs list questions without the table. `LEGACY_UNSLICED` in `harness/spec-slices.js` works this way. | `awk '/^## /{p=/Open questions/} p&&/^- /&&!/^- None/{print FILENAME; nextfile}' docs/specs/*.md` |
  | B. Rewrite their questions                                  | judgment | Consistent, but it writes reasons after the fact for choices already made, and takes slice 1 far over its 400-line target.     |                                                                                                   |

- **How old may a `trend` source be?** Default: A.

  | Option                         | Basis           | Evidence                                                                                                                    | Source                                                |
  | ------------------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
  | **A. 12 months (recommended)** | trend, judgment | The Thoughtworks Technology Radar comes out twice a year, so 12 months spans two editions. It is also the template's value. | https://www.thoughtworks.com/radar (vol. 35, 2026-11) |
  | B. 6 months                    | judgment        | Fresher, but one late edition would fail a spec.                                                                            |                                                       |

## Decisions

- 2026-12-26: drafted from the template's `evidence-based-recommendations` spec (PRs 115, 116 and 117).
- 2026-12-26: approved by Sam with every default: the check covers every new spec, the 34 older specs stay exempt by name, and a `trend` source may be at most 12 months old.

## Dependencies

- [vertical-slices](vertical-slices.md) (the exempt-by-name pattern), [context-budget](context-budget.md) (the `AGENTS.md` limits), [subagents](subagents.md), [skills](skills.md), [pre-push-review](pre-push-review.md) (the hook that reads the reviewer's report), [learning-loop](learning-loop.md) and [retro-collect-accuracy](retro-collect-accuracy.md) (the columns). No criterion of them changes.
- No human setup.

## Results

- AC-1 to AC-4: pass. `harness/evidence.test.js` ([#310](https://github.com/sam-bush-projects/Portfolio/pull/310)).
- AC-5, AC-6: pass. `harness/evidence.test.js` ([#312](https://github.com/sam-bush-projects/Portfolio/pull/312)).
- AC-7: pass. `harness/evidence.test.js` (slice 3). No retro so far names a measure, so the next one writes "None" under Data and names the first ones.
