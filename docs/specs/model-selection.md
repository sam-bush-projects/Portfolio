---
status: implemented
phase: harness
packages: [root]
---

# model-selection: one checked table of each agent's model and effort

## Problem

The five agents and the two Claude workflows each name a model in their own file, and nothing records why or when that was last checked. No agent names an effort, so it runs at whatever level the session has. `ai-review.yml` names none either, so the last check before a merge runs at the default, `medium` ([model configuration](https://code.claude.com/docs/en/model-config)). Ported from template PR sam-bush-projects/ai-bootstrap#73 (issue #276), with the lessons of job-alerts' port.

## Scope

In:

- `docs/models.md`: which model and effort runs each agent and Claude workflow, and why, with the date it was last checked. A second table advises which model to start a session on.
- `effort` in the five agent files, and `--effort high` in `ai-review.yml`. No model changes.
- `checkModels()` in `harness/models.js`: fails `npm run check` when a file and the table disagree.

Out:

- Naming the model exception in `implement-spec`, and a `Models:` line in the PR body → the template's slice 2, not built there yet. It arrives as its own `template-sync` issue.
- A Haiku `Explore` agent → the template's slice 3, the same way.
- A model in `.claude/settings.json` → not planned. It would start every session on the same model, small ones included.

## Behaviour

### `docs/models.md`

It has a line `Checked: YYYY-MM-DD`. Models are aliases (`opus`, `sonnet`, `haiku`), never full IDs, so the table doesn't age with each release.

**Agents** (checked against the files):

| Runs                                     | Model  | Effort | Why                                                                                       |
| ---------------------------------------- | ------ | ------ | ----------------------------------------------------------------------------------------- |
| `planner`                                | opus   | medium | Turns a spec into decisions every later step follows. A wrong plan costs the whole slice. |
| `test-writer`                            | sonnet | medium | Well-scoped: the criteria and the AC → test map are given.                                |
| `implementer`                            | sonnet | medium | Well-scoped: a reviewed plan, failing tests and `npm run check` say when it is done.      |
| `refactorer`                             | sonnet | medium | Well-scoped: the files are fixed, tests catch broken behaviour, the `reviewer` reads it.  |
| `reviewer`                               | opus   | high   | Last check before a push. It must find what the author missed.                            |
| `.github/workflows/ai-review.yml`        | opus   | high   | The same job as `reviewer`.                                                               |
| `.github/workflows/conflict-autofix.yml` | sonnet | medium | Small and well-scoped: keep both sides of a few conflicted files, then CI checks it.      |

**Sessions** (advice; the human picks the model when starting one):

| Session                                                                            | Model  | Why                                                                        |
| ---------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| Write or amend a spec, run a retro                                                 | opus   | Open-ended judgment, little to check it against.                           |
| Build a slice (`implement-spec`)                                                   | opus   | Runs the agents, checks their reports, reads the diff. The bulk is Sonnet. |
| Fix one red CI check, do a port that needs no spec, record a result, small doc fix | sonnet | Small and well-scoped, with a check or a merged PR to compare with.        |
| A bug nobody has explained yet                                                     | opus   | The cause is unknown, so the task is not well-scoped.                      |

**Rules:** the main session passes no `model` or `effort` when it starts an agent, because either overrides the agent file. One exception: the `implementer` or `test-writer` run that fixes a review's blocking findings gets `model: opus`. The limit of 2 review rounds doesn't change.

### Checker

`checkModels(root)` compares each Agents row with the agent file's `model` and `effort`, or with `--model` and `--effort` in the workflow's `claude_args`. It returns one message per problem:

- `docs/models.md: no Checked: YYYY-MM-DD line`
- `docs/models.md: <runs>: model "<value>" is not opus, sonnet or haiku`
- `docs/models.md: <runs>: effort "<value>" is not low, medium, high, xhigh or max`
- `docs/models.md: <runs>: file not found`
- `<file>: model "<found>" differs from docs/models.md ("<expected>")`, and the same for `effort`. An absent value is shown as `none`.
- `<file>: no row in docs/models.md`, for an agent, or a workflow that uses `anthropics/claude-code-action`.

An invalid value in the table is reported alone, without also comparing that field. `<file>` is the bare name for an agent (`reviewer.md`) and the full path for a workflow. A missing `docs/models.md` counts as an empty one.

### Differences from the template

- The models are already set here, so only efforts are new. The template replaced decisions in its `subagents` and `pr-loop` specs; here both already name these models, so this PR touches one spec.
- The table starts with a `refactorer` row, which the template added later.

### Known limit

`CLAUDE_CODE_EFFORT_LEVEL` in a person's shell overrides the agents' effort. The checker can't see it.

## Acceptance criteria

- **AC-1:** Given the repo, when `checkModels()` runs, then it returns no messages, and `docs/models.md` has the `Checked:` line, both tables, and the seven Agents rows with the models and efforts above. Proof: `harness/models.test.js`
- **AC-2:** Given a temp project where `implementer.md` has a model that differs from its row, `reviewer.md` has no `effort`, one row's model is `claude-opus-5-6`, one row's effort is `hihg`, one row names a missing file, an extra agent has no row and the `Checked:` line is gone, when `checkModels()` runs, then it returns exactly the matching message for each. Proof: `harness/models.test.js`
- **AC-3:** Given a temp workflow that uses `anthropics/claude-code-action` with no `--model`, with a `--model` or `--effort` that differs from its row, or with no row, when `checkModels()` runs, then it returns a message naming the workflow. With matching flags it returns none. Proof: `harness/models.test.js`
- **AC-4:** Given `AGENTS.md` and `docs/models.md`, when the test reads them, then the Subagents section links `docs/models.md` and says to pass no model or effort otherwise, and the Rules section has the one exception (`model: opus` for the run that fixes blocking findings). Proof: `harness/models.test.js`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                    | What ships                                                                                                           | Est. core lines |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: `docs/models.md`, the efforts in the agents and the CI reviewer, and the check in `npm run check`. | 390             |

The estimate includes this spec. The slice changes more than 4 files outside tests and docs (five agent files, one workflow, `harness/models.js`). It stays whole because each agent file changes by one line, and the check fails if any is left out.

## Open questions

- Which effort do the `reviewer` and the CI reviewer get? Default: `high`, as in the template and job-alerts. The docs recommend it for "work where verification matters". It uses more tokens per review than today's `medium`.
- Which effort do the other agents get? Default: `medium`, the current default for Opus 5.6 and Sonnet 5.6, now fixed instead of following the session.

## Decisions

- 2026-12-26: Sam approved the spec as drafted (decision card in the project thread), with both reviewers at `high` effort.

## Dependencies

- `subagents`, `refactor-step`, `pr-loop` and `conflict-autofix`: they set the models this table records.
- `context-budget`: `AGENTS.md` has 2 bytes left under its cap, so the new line replaces text that the Hooks section already says.
- `template-sync`: the ledger row for template PR #73.

## Results

None yet. Every criterion is proved by a test.
