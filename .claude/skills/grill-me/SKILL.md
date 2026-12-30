---
name: grill-me
description: Use when a human brings a new idea, runs /grill-me, or wants to plan or think through something before building it. Interviews the person about an idea and writes a one-page brief both sides agree on.
---

# grill-me

Draw the plan out of the person, one decision at a time, until you both mean the same thing. It ends in a brief for `write-spec`. An agreed brief is not an approved spec, and nothing is built from a brief alone. Method adapted from Matt Pocock's skills plugin (MIT).

## Read first

- `AGENTS.md` (in context): the product, Conventions and Boundaries.
- `docs/specs/README.md`: the spec index, to see what already covers the idea.
- `docs/briefs/_template.md`: the sections of a brief.
- Any brief on the same topic in `docs/briefs/`, and the code the idea involves.

## Steps

1. Look up facts yourself, in the files above, and ask the person only for decisions.
2. Restate the idea in two or three sentences, so that a wrong reading shows up at once. Even when the idea is clear, restate it, ask one short round and still ask the final question in step 9.
3. Ask in rounds: each round holds every question that can be answered now. A question that depends on an unanswered one waits for a later round.
4. Number the questions. Give each one a recommended answer and the reason for it, so the person can reply briefly. For example:

   ```text
   1. Who is it for? Recommended: only you, because nothing in the idea needs accounts.
   2. What if the page is down? Recommended: retry next run, because a late alert costs little.

   Reply "yes to all", or "2: no, because …".
   ```

5. Cover these topics, skipping any that the idea or the repo already settles:
   - the goal, and who it is for;
   - what success looks like;
   - what is in and out;
   - the main path a visitor takes;
   - what happens when things go wrong;
   - limits: data, cost, security, deadlines, and that merging deploys the live site;
   - the smallest useful first version.
6. Follow up on a vague answer. When an answer contradicts an earlier one or the repo, name the conflict and ask; never pick a side silently.
7. End when no question is left open, or when the person says to stop. Every question still open then becomes an assumption, with the recommended answer. When the person says to skip the interview instead, write no brief and go to `write-spec`, which works from the request.
8. Write `docs/briefs/<slug>.md` (kebab-case slug) from `docs/briefs/_template.md`, on about one page, with `status: draft`. If that file exists, continue a draft, and ask before you change an agreed one.
9. Show the brief and ask: "Is this what you want to build?" Only after a yes, set `status: agreed` and put today's date (YYYY-MM-DD) in `agreed-date`. Otherwise change the brief, keep it a draft and ask again.
10. Say that the brief is an uncommitted file that exists only in this checkout, and that it ships with the spec in slice 1's PR unless the person asks to commit it sooner.
11. When `write-spec` started the interview, or the person described a new idea without naming a skill, go back to `write-spec` in the same checkout with the agreed brief, without asking whether to go on. Otherwise offer `write-spec` in the same checkout as the next step. When the brief lists more than one spec, name the one to write first.

## Never

- Write code, tests or a spec during the interview.
- Set `status: agreed` without the person's yes.
- Ask the person for a fact you can look up.
- Treat an agreed brief as an approved spec, or build from it.
- Put secrets, tokens or real credentials in a brief.

## Stop and report if

- No person is there to answer, as in a CI run or a subagent. Don't answer your own questions; report the questions instead.
- The idea contradicts `AGENTS.md` or an approved spec. Name both and ask which wins.
- A spec already covers the idea. Name it and ask whether to go on.

## Report

Tell the person, in this order:

- the brief's path and status (`draft`, or `agreed` with the date);
- that the brief is uncommitted and exists only in this checkout;
- the assumptions they have not confirmed;
- the specs to write, in order, and which is first;
- Risks: human-only steps the idea will need, with the exact commands the human runs, or "none".
