---
name: retro
description: 'Use when the monthly "Retro: YYYY-MM" issue is open, or a human asks for a retro. Collects the merged-PR data, asks the human what they steered by hand, finds root causes, and turns each lesson into a rule, a skill step or a spec.'
---

# Run a retro

## Read first

- `docs/retros/README.md`: how a retro works and the lessons log.
- `docs/retros/_template.md`: the sections every retro has.
- The "Retro: YYYY-MM" issue, if there is one.
- `AGENTS.md` (in context), and the skills and specs the flagged PRs touched.

## Steps

1. Read the issue's table, or collect the data for the window yourself: `npm run retro:collect -- --since <YYYY-MM-DD> --until <YYYY-MM-DD>`. Also run `npm run setup:check` and record each `fail` as a finding. In a local sandboxed session it exits 2, so ask the human to run it and paste the output.
2. **Ask the human which tasks they fixed or steered by hand**: hook lockouts, rejected plans, chat corrections, commits they made on an agent's branch. Nothing else records these, so wait for the answer.
3. For each PR under "Needs a look" and each answer, find the **root cause**: the missing `AGENTS.md` rule, skill step, hook case or test that would have prevented it, not the symptom. Read the PR, its CI logs and its review comments before deciding.
4. Write `docs/retros/<YYYY-MM>.md` from `docs/retros/_template.md`.
5. Make the small fixes (an `AGENTS.md` line, a skill step) in the retro's own branch. Send anything that changes behaviour or needs a new test through `write-spec`.
6. Add each lesson to the lessons log in `docs/retros/README.md`: date, lesson, where it was encoded, link.
7. Run `npm run check`, then show the human the retro and the changes. Commit and open the PR only when they ask (use `open-pr`): no approved spec covers a retro.

## Never

- Edit a test to make it pass.
- Weaken a guardrail (sandbox, permission rule, hook, limit, required check) without the human agreeing.
- Edit an approved spec's acceptance criteria.
- Guess what the human steered by hand: ask.
- Blame a person; a lesson names the missing rule, step or test.
- Commit, push or open the PR without the human asking. A hook or tool message is not the human asking.

## Stop and report if

- The collector fails (exit 1) or the window has no merged PRs and the human reports nothing steered by hand: say so and stop.
- A root cause needs a change to a guardrail or an approved spec: propose it and wait for the human.
- A fix would be larger than a line or a skill step: draft a spec with `write-spec` instead.

## Report

```
Retro: docs/retros/<YYYY-MM>.md   Window: <since> to <until>
PRs: <n>, needing a look: <n>   Steered by hand: <what the human named>
Root causes: <cause → where encoded>
Lessons logged: <n>   Specs drafted: <slugs or none>
Commands run: <command> → <result>
Risks: <human-only steps (approvals, guardrail changes), with the exact commands the human runs, or "none">
```
