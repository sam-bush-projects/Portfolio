---
status: implemented
phase: harness
packages: [root]
---

# grill-me: a planning interview that ends in a brief both sides agree on

## Problem

A person with a rough idea for the site goes straight to `write-spec`, which either drafts a whole spec around guesses or stops because the request is too vague. The person then has to find the wrong guesses in a long document. The maintainer wants a step before the spec that draws the plan out of them, one decision at a time, until both sides mean the same thing. Ported from the template's `grill-me` spec (`sam-bush-projects/ai-bootstrap`); the method is adapted from Matt Pocock's skills plugin (MIT), which this skill doesn't need installed.

## Scope

In:

- A `grill-me` skill that interviews the person and writes a one-page brief.
- `docs/briefs/_template.md`, the brief's sections.
- `write-spec` starts from an agreed brief when there is one, and doesn't ask again what it settles.
- `AGENTS.md`: a row in the Skills table, and `briefs/` on the existing `docs/` line of the map.

Out:

- Acceptance criteria, slices and file-level design → `write-spec` and `planner`, after the brief.
- A required interview → not planned. A small fix or a clear request goes straight to `write-spec`.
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
9. Offers `write-spec` in the same checkout as the next step, and names the first spec when there are several.

The brief fits on one page, with these sections: Goal, Who it is for, Success looks like, In, Out, How it works, Decisions, Assumptions, Specs to write.

`write-spec` looks in `docs/briefs/` for a brief on the topic and uses it only when it says `status: agreed`. It copies the brief's decisions into Decisions, turns each assumption into an open question with its default, and links the brief under Dependencies. With no agreed brief it works from the request, as today. When the request is too vague for observable criteria, it suggests `grill-me` once. An agreed brief is not an approved spec, and nothing is built from a brief alone.

## Acceptance criteria

- **AC-1:** Given `.claude/skills/` and `AGENTS.md`, when the skills tests run, then exactly seven skills exist, `grill-me` among them, it passes the checks every skill gets (name, a description that starts with "Use when", sections, paths, Risks), and the `AGENTS.md` Skills table lists it. Proof: `harness/skills.test.js`
- **AC-2:** Given `grill-me`, when the test reads it, then its Steps say to look up facts and ask only for decisions, to ask in rounds, to number the questions, to give each a recommended answer and its reason, to hold back a question that depends on an open one, and to turn unanswered questions into assumptions. Its Never forbids writing code, tests or a spec during the interview, and setting `status: agreed` without the person's yes. It never names `mattpocock-skills`. Proof: `harness/grill-me.test.js`
- **AC-3:** Given `docs/briefs/_template.md`, when the test reads it, then its frontmatter has `status: draft` and an `agreed-date` key, and it has exactly the nine sections from Behaviour, in order. `grill-me`'s Steps name the template and `docs/briefs/<slug>.md`, and its Steps and Report both say the brief is uncommitted. Proof: `harness/grill-me.test.js`
- **AC-4:** Given `write-spec`, when the test reads it, then its Steps use a brief only when it says `status: agreed`, turn its assumptions into open questions, and work from the request when there is no agreed brief; and it suggests `grill-me` for a vague request. Proof: `harness/grill-me.test.js`
- **AC-5:** Given a real idea, when a human runs `/grill-me <idea>` in Claude Code in this repo, then the agent asks at least one round of numbered questions with recommended answers before it writes any file, says the brief is uncommitted, and sets `agreed` only after the human says yes. Live procedure.

## Slices

| #   | ACs                          | What ships                                                                                                        | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the skill, the brief template and `write-spec` starting from an agreed brief, with their tests. | 370             |

One slice, because a brief that `write-spec` ignores is no use on its own. It shows no size sign.

## Open questions

- How does a brief reach `master`? Default: it ships with the spec in slice 1's PR, so an idea costs no extra PR (each merge redeploys the live site).
- May this change the `skills` and `learning-loop` tests from six skills to seven? Default: yes. It is recorded under Decisions here, not in those two specs, because a PR may touch only one spec (as `vertical-slices` did).

## Decisions

- 2026-12-25: Approved by Sam with every default: a brief ships with the spec in slice 1's PR, and the `skills` (AC-1) and `learning-loop` (AC-10) tests go from six skills to seven, recorded here because a PR may touch only one spec.

## Dependencies

- `skills`, `specs-first`, `vertical-slices`, `learning-loop` and `context-budget`: all merged. `context-budget` keeps `AGENTS.md` under 200 lines; it has 198, and this adds one.

## Results

| AC           | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 to AC-4 | ✅ 2026-12-25: `harness/skills.test.js` and `harness/grill-me.test.js` pass; 8 tests in them, new, changed or reading the changed skill list, failed before the skill existed.                                                                                                                                                                                                                                                                                                                                           |
| AC-5         | ✅ 2026-12-25, Sam's local Claude Code session (Node 26.15.0), started without an idea; the real idea, an RSS feed for the blog, was picked in round 1. It asked two rounds of numbered questions with recommended answers (3, then 10) before it wrote any file. It wrote `docs/briefs/blog-rss-feed.md` as a draft, and said it is an uncommitted file that exists only in that checkout. It did not take an unrelated command as a yes and asked again. Sam confirmed that the brief became `agreed` after their yes. |

Found in the live run: `/grill-me` with no idea still works. The agent looks at the repo, then suggests ideas in round 1.
