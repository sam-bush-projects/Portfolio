# Models and effort

Which model and effort runs each agent and Claude workflow, and why. Spec: [model-selection](specs/model-selection.md). `npm run check` fails when a file and the Agents table disagree (`harness/models.js`).

Checked: 2026-12-26

Models are aliases (`opus`, `sonnet`, `haiku`), never full IDs, so the tables don't age with each release.

## Agents

| Runs                                     | Model  | Effort | Why                                                                                       |
| ---------------------------------------- | ------ | ------ | ----------------------------------------------------------------------------------------- |
| `planner`                                | opus   | medium | Turns a spec into decisions every later step follows. A wrong plan costs the whole slice. |
| `test-writer`                            | sonnet | medium | Well-scoped: the criteria and the AC → test map are given.                                |
| `implementer`                            | sonnet | medium | Well-scoped: a reviewed plan, failing tests and `npm run check` say when it is done.      |
| `refactorer`                             | sonnet | medium | Well-scoped: the files are fixed, tests catch broken behaviour, the `reviewer` reads it.  |
| `reviewer`                               | opus   | high   | Last check before a push. It must find what the author missed.                            |
| `.github/workflows/ai-review.yml`        | opus   | high   | The same job as `reviewer`.                                                               |
| `.github/workflows/conflict-autofix.yml` | sonnet | medium | Small and well-scoped: keep both sides of a few conflicted files, then CI checks it.      |

## Sessions

Advice: the human picks the model when starting a session.

| Session                                                                            | Model  | Why                                                                        |
| ---------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| Write or amend a spec, run a retro                                                 | opus   | Open-ended judgment, little to check it against.                           |
| Build a slice (`implement-spec`)                                                   | opus   | Runs the agents, checks their reports, reads the diff. The bulk is Sonnet. |
| Fix one red CI check, do a port that needs no spec, record a result, small doc fix | sonnet | Small and well-scoped, with a check or a merged PR to compare with.        |
| A bug nobody has explained yet                                                     | opus   | The cause is unknown, so the task is not well-scoped.                      |

## Rules

- The main session passes no `model` or `effort` when it starts an agent, because either overrides the agent file.
- One exception: the `implementer` or `test-writer` run that fixes a review's blocking findings gets `model: opus`. The limit of 2 review rounds doesn't change.
- Known limit: `CLAUDE_CODE_EFFORT_LEVEL` in a person's shell overrides the agents' effort. The check can't see it.
