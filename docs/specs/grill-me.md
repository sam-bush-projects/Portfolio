---
status: approved
phase: harness
packages: [root]
evidence-date: 2026-12-30
---

# grill-me: a planning interview that ends in a brief both sides agree on

## Problem

A person with a rough idea for the site goes straight to `write-spec`, which either drafts a whole spec around guesses or stops because the request is too vague. The person then has to find the wrong guesses in a long document. The maintainer wants a step before the spec that draws the plan out of them, one decision at a time, until both sides mean the same thing. Ported from the template's `grill-me` spec (`sam-bush-projects/ai-bootstrap`); the method is adapted from Matt Pocock's skills plugin (MIT), which this skill doesn't need installed.

Slice 1 made the interview optional: `write-spec` suggests it only when a request is too vague for observable criteria. So a new idea can still go straight to a draft spec with the agent's guesses in it. Slice 2 makes the interview the first step of every new idea. Ported from slice 2 of the template's spec (its PR 152).

## Scope

In:

- A `grill-me` skill that interviews the person and writes a one-page brief.
- `docs/briefs/_template.md`, the brief's sections.
- `write-spec` starts from an agreed brief when there is one, and doesn't ask again what it settles.
- `AGENTS.md`: a row in the Skills table, and `briefs/` on the existing `docs/` line of the map.
- Slice 2: `write-spec` runs the interview first when a request is a new idea, and carries on from the agreed brief.

Out:

- Acceptance criteria, slices and file-level design → `write-spec` and `planner`, after the brief.
- An interview for work that is not a new idea (see **What counts as a new idea**) → it goes straight to `write-spec`.
- A hook or check that blocks a spec with no brief → not planned. The skills carry the rule.
- Checking each brief's content in `npm run check` → not planned. The person confirms it, and the spec made from it is checked.
- `README.md` → not needed: it covers running the site, not the agent workflow.

## Behaviour

The person runs `/grill-me <idea>`, or says they want to plan or think something through before building it. The agent then:

1. Reads what the repo already says about the idea (`AGENTS.md`, the spec index, briefs on the topic, the code involved). It looks up facts itself and asks the person only for decisions.
2. Restates the idea in two or three sentences, so that a wrong reading shows up at once.
3. Asks in rounds. A round holds every question that can be answered now; one that depends on an unanswered question waits for a later round. Questions are numbered, and each has a recommended answer and its reason, so the person can reply "yes to all" or "2: no, because …".
4. Covers, unless already settled: the goal and who it is for, what success looks like, what is in and out, the main path a visitor takes, what happens when things go wrong, limits (data, cost, security, deadlines, and that merging deploys the live site), and the smallest useful first version.
5. Follows up on a vague answer, and names a conflict with an earlier answer or the repo instead of picking a side.
6. Ends when no question is open or the person says to stop. A question still open becomes an assumption, with the recommended answer.
7. Writes `docs/briefs/<slug>.md` with `status: draft`, shows it and asks "Is this what you want to build?" Only a yes makes it `status: agreed`, with the date in `agreed-date`.
8. Says that the brief is an uncommitted file that exists only in this checkout, and that it ships with the spec in slice 1's PR unless the person asks to commit it sooner. The template's skill leaves this out.
9. Offers `write-spec` in the same checkout as the next step, and names the first spec when there are several. Slice 2 changes this for a new idea (below).

The brief fits on one page, with these sections: Goal, Who it is for, Success looks like, In, Out, How it works, Decisions, Assumptions, Specs to write.

`write-spec` looks in `docs/briefs/` for a brief on the topic and uses it only when it says `status: agreed`. It copies the brief's decisions into Decisions, turns each assumption into an open question with its default, and links the brief under Dependencies. With no agreed brief it works from the request, but a new idea gets its brief first (slice 2, below). When a request that is not a new idea is too vague for observable criteria, it suggests `grill-me` once. An agreed brief is not an approved spec, and nothing is built from a brief alone.

### A new idea starts with the interview (slice 2)

**What counts as a new idea:** a request for something that doesn't exist yet, such as a new page, feature or harness layer, that no agreed brief, spec or dated decision describes. These are not new ideas:

- a fix, or a change to something an existing spec covers;
- a template port;
- a lesson from a retro.

A blog post needs no spec, so this rule never reaches it. When the agent can't tell, it treats the request as a new idea.

1. The person describes the idea in their own words. They don't need to name a skill.
2. `write-spec` finds no agreed brief, says in one line that it starts with a few questions, and runs `grill-me`. No spec file exists yet.
3. The interview fits the idea. `grill-me` already skips every topic that the idea or the repo settles, so a clear idea gets the restatement and one short round. It never skips the restatement or the "Is this what you want to build?" question.
4. After the yes, `grill-me` says that the brief is uncommitted, as today, and hands it back to `write-spec`, which drafts the spec in the same checkout and session without asking whether to go on.
5. The person can skip the interview by saying so. `write-spec` then works from the request, and each guess it makes becomes an open question. The agent never skips it on its own.

With no person there to answer, `grill-me` stops and reports its questions, as it does today, and no spec is drafted.

## Acceptance criteria

- **AC-1:** Given `.claude/skills/` and `AGENTS.md`, when the skills tests run, then exactly seven skills exist, `grill-me` among them, it passes the checks every skill gets (name, a description that starts with "Use when", sections, paths, Risks), and the `AGENTS.md` Skills table lists it. Proof: `harness/skills.test.js`
- **AC-2:** Given `grill-me`, when the test reads it, then its Steps say to look up facts and ask only for decisions, to ask in rounds, to number the questions, to give each a recommended answer and its reason, to hold back a question that depends on an open one, and to turn unanswered questions into assumptions. Its Never forbids writing code, tests or a spec during the interview, and setting `status: agreed` without the person's yes. It never names `mattpocock-skills`. Proof: `harness/grill-me.test.js`
- **AC-3:** Given `docs/briefs/_template.md`, when the test reads it, then its frontmatter has `status: draft` and an `agreed-date` key, and it has exactly the nine sections from Behaviour, in order. `grill-me`'s Steps name the template and `docs/briefs/<slug>.md`, and its Steps and Report both say the brief is uncommitted. Proof: `harness/grill-me.test.js`
- **AC-4:** Given `write-spec`, when the test reads it, then its Steps use a brief only when it says `status: agreed`, turn its assumptions into open questions, and work from the request when there is no agreed brief; and it suggests `grill-me` for a vague request. Proof: `harness/grill-me.test.js`
- **AC-5:** Given a real idea, when a human runs `/grill-me <idea>` in Claude Code in this repo, then the agent asks at least one round of numbered questions with recommended answers before it writes any file, says the brief is uncommitted, and sets `agreed` only after the human says yes. Live procedure.
- **AC-6:** Given `write-spec`, when the test reads it, then its Steps say to run `grill-me` before creating the spec file when the request is a new idea with no agreed brief, name the kinds of request that are not new ideas (a fix, a change to something a spec covers, a template port, a retro lesson), treat an unclear case as a new idea, let only the person skip the interview, and turn each guess after a skip into an open question. Proof: `harness/grill-me.test.js`
- **AC-7:** Given `grill-me`, when the test reads it, then its description says to use it when a human brings a new idea, and its Steps say to restate the idea and ask for the final yes even when the idea is clear, and to go back to `write-spec` with the agreed brief, without asking, when `write-spec` started the interview. Proof: `harness/grill-me.test.js`
- **AC-8:** Given `AGENTS.md`, when the test reads it, then the `grill-me` row of the Skills table says to use it when a human brings a new idea. Proof: `harness/grill-me.test.js`
- **AC-9:** Given a new session in this repo after slice 2 merges, when a human describes a new idea without naming a skill, then the agent's first questions are a numbered `grill-me` round, no new file is in `docs/specs/` until the brief is `agreed`, and the draft spec links that brief. Live procedure.

## Slices

| #   | ACs                          | What ships                                                                                                          | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the skill, the brief template and `write-spec` starting from an agreed brief, with their tests.   | 370             |
| 2   | AC-6, AC-7, AC-8, AC-9       | A new idea starts with the interview: `write-spec` runs `grill-me` first and drafts the spec from the agreed brief. | 200             |

Slice 1 is one slice, because a brief that `write-spec` ignores is no use on its own. Slice 2 changes the same two skills. Neither shows a size sign.

## Open questions

- **How does a brief reach `master`?** Default: A (settled 2026-12-25).

  | Option                                              | Basis    | Evidence                                                           | Source |
  | --------------------------------------------------- | -------- | ------------------------------------------------------------------ | ------ |
  | **A. With the spec, in slice 1's PR (recommended)** | judgment | An idea costs no extra PR, and each merge redeploys the live site. |        |
  | B. In its own PR                                    | judgment | The brief is safe sooner, at the cost of one more PR and deploy.   |        |

- **May this change the `skills` and `learning-loop` tests from six skills to seven?** Default: A (settled 2026-12-25).

  | Option                                                  | Basis    | Evidence                                                | Source |
  | ------------------------------------------------------- | -------- | ------------------------------------------------------- | ------ |
  | **A. Yes, recorded under Decisions here (recommended)** | judgment | A PR may touch only one spec, as `vertical-slices` did. |        |
  | B. Amend those two specs first                          | judgment | Each spec stays exact, at the cost of two more PRs.     |        |

- **When does the interview run (slice 2)?** Default: A.

  | Option                                                           | Basis          | Evidence                                                                                                                                                   | Source                                                                           |
  | ---------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
  | **A. Every new idea, unless the person says skip (recommended)** | data, judgment | While it was optional (since PR 245, 2026-12-25), 17 specs were added here, some of them template ports, and no brief. A clear idea costs one short round. | `git log --diff-filter=A --name-only 9c1482f..7855955 -- docs/specs docs/briefs` |
  | B. Every request, fixes and ports included                       | judgment       | Nothing slips through, but a one-line fix or a port gets an interview about something already settled.                                                     |                                                                                  |
  | C. Only when the agent finds the idea unclear                    | judgment       | The fewest questions, but an agent that guessed wrong doesn't know that it is unclear. This is close to today's rule.                                      |                                                                                  |

## Decisions

- 2026-12-25: Approved by Sam with every default: a brief ships with the spec in slice 1's PR, and the `skills` (AC-1) and `learning-loop` (AC-10) tests go from six skills to seven, recorded here because a PR may touch only one spec.
- 2026-12-30: Sam approved slice 2 (decision card in the project thread) at its default: every new idea starts with the interview, unless the person says skip.

## Dependencies

- `skills`, `specs-first`, `vertical-slices`, `learning-loop` and `context-budget`: all merged. `context-budget` keeps `AGENTS.md` under 200 lines; it has 198, and this adds one.

## Results

| AC           | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 to AC-4 | ✅ 2026-12-25: `harness/skills.test.js` and `harness/grill-me.test.js` pass; 8 tests in them, new, changed or reading the changed skill list, failed before the skill existed.                                                                                                                                                                                                                                                                                                                                           |
| AC-5         | ✅ 2026-12-25, Sam's local Claude Code session (Node 26.15.0), started without an idea; the real idea, an RSS feed for the blog, was picked in round 1. It asked two rounds of numbered questions with recommended answers (3, then 10) before it wrote any file. It wrote `docs/briefs/blog-rss-feed.md` as a draft, and said it is an uncommitted file that exists only in that checkout. It did not take an unrelated command as a yes and asked again. Sam confirmed that the brief became `agreed` after their yes. |
| AC-6 to AC-8 | ✅ 2026-12-30: `harness/grill-me.test.js` passes; its six new tests failed before the skills and `AGENTS.md` changed.                                                                                                                                                                                                                                                                                                                                                                                                    |

Found in the live run: `/grill-me` with no idea still works. The agent looks at the repo, then suggests ideas in round 1.
