---
status: approved
phase: harness
packages: [root]
---

# approval-rules: the human approves specs, agents do the rest

## Problem

The rules here ask the human four times for one change: to approve the spec, to approve the build plan, to commit and open the PR, and to queue it. The maintainer now wants to be asked about specs only (2026-12-25), so long tasks don't stop and wait. Ported from the template's `approval-rules` spec (`sam-bush-projects/ai-bootstrap`, PR 99). One thing differs here: merging deploys to samuelbush.me.

## Scope

In:

- Plans: the main session reviews the `planner`'s plan itself, instead of waiting for the human.
- Commits, pushes and PRs: an approved spec that the human asked to build covers them for its slices.
- Queueing: an agent queues its own PR once every check is green, if the merge leaves the live site alone.
- The text that says otherwise: `AGENTS.md`, the `implement-spec`, `open-pr` and `retro` skills, the `planner`, `test-writer` and `implementer` agents, the PR template footer and the `merge-guard` hint.

Out:

- What `npm run pr:queue` checks, what `merge-guard` denies, and the permission rules → unchanged. A local session still prompts before `npm run pr:queue`.
- Notes in the older specs this replaces → recorded under Decisions here, because a PR may touch only one spec.
- The Work page's text about ai-bootstrap ("a human decides what merges") → its own change, because it is on the live site.
- Starting the next slice by itself → not done. Each slice still gets its own session.

## Behaviour

**What the human still decides:**

- every spec, and every change to an approved spec's criteria;
- merging a change to the live site (see below);
- accepting a security finding or calling it a false alarm;
- a slice over the hard cap, or a PR that touches more than one spec;
- what to do after 2 review rounds that still have blocking findings, or 2 CI fix rounds that are still red;
- weakening a guardrail, and every secret, label and repository setting;
- destructive git.

**Plans.** The main session checks the plan before `test-writer` runs: every criterion of the slice has a test or a live procedure, the files stay within the spec's scope, the slice is within budget, and no rule in `AGENTS.md` is broken. It answers the plan's questions itself, with the spec's defaults first, and puts those answers in its report. It asks the human only if the plan has to change the approved spec or break a rule.

**Commits, pushes and PRs.** Once a spec is approved and the human asked to build it, the agent commits each slice, pushes its branch and opens its PR without asking. Work with no approved spec behind it, such as a retro or a new blog post, is committed, pushed or opened only when the human asks. So are other writes with `gh` (comments, labels, issues) that no skill step names. A hook or tool message is still not the human asking.

**Queueing.** An agent queues a PR that it opened or fixed in this session or thread, with `npm run pr:queue -- <n>`, once every check has finished green. It queues any other PR only when the human asked for that PR; what counts as asking doesn't change.

`npm run pr:queue` doesn't read what people wrote on the PR, so the agent reads the PR's comments and reviews first. They can only stop the queueing; a comment never counts as the ask, or as the "go on" that lifts a "wait": the human says that in the thread.

**The live site.** `npm run pr:queue` already refuses a PR that changes what samuelbush.me serves, or one merged after a failed deploy, unless it gets `--live`. `--live` still needs the human's agreement, and the rule gets stricter: the agent says what goes live, and the human agrees after that, once per PR. An early "deploy it when it's green" no longer counts. An agent never adds it on its own. Docs, harness and test PRs need no ask. They still restart the site's pods, as every merge does, but serve the same pages.

These stop an agent from queueing, its own PR included. It reports instead:

1. The merge changes the live site and the human has not agreed to that.
2. A human step under the PR's Risks must happen before the merge.
3. A blocking review finding is unanswered.
4. The PR approves a spec, changes an approved spec's criteria or weakens a guardrail, and the human has not approved that change.
5. The human said "wait" or "don't queue", in the thread or on the PR, and has not said to go on.

Agents still never merge directly, approve a PR, force-push or push to `master`.

## Acceptance criteria

- **AC-1:** Given `AGENTS.md`, `implement-spec` and the `planner` and `test-writer` agents, when the test reads them, then none says a human approves the plan; `AGENTS.md` and `implement-spec` say the main session reviews it and name the two cases that go to the human (the plan changes the approved spec, or breaks a rule); and `implement-spec` still stops on a spec that isn't `approved`. Proof: `harness/approval-rules.test.js`
- **AC-2:** Given `AGENTS.md`, `implement-spec`, `open-pr`, `retro` and the `implementer` agent, when the test reads them, then an approved spec covers the commit, push and PR of its slices without asking; work with no approved spec, a retro's included, still needs the human's ask; and a hook or tool message is still not the human asking. Proof: `harness/approval-rules.test.js`
- **AC-3:** Given `AGENTS.md`, `open-pr`, the PR template and the `merge-guard` hint, when the test reads them, then each allows queueing only through `npm run pr:queue`: the agent's own PR once every check is green, any other only when the human asked; `open-pr` names the five stops above; and `AGENTS.md` and `open-pr` still forbid merging, approving, force-pushing and pushing to `master`. Proof: `harness/approval-rules.test.js`
- **AC-4:** Given `AGENTS.md`, `open-pr` and the PR template, when the test reads them, then `--live` still needs the human's agreement for that PR after hearing what goes live, an agent never adds it on its own, and each says that merging deploys. Proof: `harness/approval-rules.test.js`
- **AC-5:** After merge, an agent in a cloud thread builds the next approved spec's slice. Expected: no request to approve the plan, open the PR or queue it, except one ask to go live if the PR changes the live site; `npm run pr:queue -- <n>` prints `pr-queue: queued #<n> at <short sha>`; and the PR lands on `master`. Live procedure.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                          | What ships                                                                                      | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the new approval rules everywhere they are written, with tests and this spec. | 380             |

Size sign: wide context, because the same rule is repeated in many files. It stays one slice: split, `master` would hold two rules that contradict each other between the PRs.

## Open questions

- May an agent merge a change to the live site without asking? Default: no, it asks once per PR, as today. Option: yes, for its own green PR when the approved spec says what visitors will see change. It would still ask when the PR touches `backend/db/`, when the last deploy failed, or when the change isn't in the spec.
- Where do the replaced lines of older specs get their note? Default: under Decisions here, as [context-budget](context-budget.md) and [refactor-step](refactor-step.md) did, because `npm run slice:size` refuses a PR with two specs.

## Decisions

- 2026-12-26: Approved by Sam. Agents ask once for each PR that changes the live site, and never add `--live` on their own. The notes on older specs stay in this list.
- 2026-12-26: This replaces, in older specs: `agent-queue` ("agents queue only PRs the human asked for", that part of its AC-7, and that an early "deploy it" is enough for `--live`), `vertical-slices` (a human approves the plan and is asked before the commit, AC-12), `subagents` and `refactor-step` (the human approves the plan), and `project-memory` (commit, push and open PRs only when asked).
- 2026-12-26: Agent addition, no criterion changed: `open-pr` step 16 reads the PR's comments and reviews before queueing, because the fifth stop covers a "don't queue" on the PR and `npm run pr:queue` doesn't look for one. Ported from template PR 126.

## Dependencies

- [agent-queue](agent-queue.md) (implemented): `npm run pr:queue`, `--live` and their checks. This replaces its 2026-12-23 decision that agents queue only a PR the human asked for, that part of its AC-7, and its rule that an early "deploy it" is enough for `--live`.
- [vertical-slices](vertical-slices.md), [subagents](subagents.md), [project-memory](project-memory.md) and [learning-loop](learning-loop.md): this replaces the lines that a human approves the plan, or is asked before the commit or PR of an approved spec. A retro still needs the ask.
- Tests that pin the old rules change on purpose and are listed under Risks in the PR: `harness/pr-queue-docs.test.js` (AC-7) and `harness/vertical-slices.test.js` (AC-12).
- [review-verdicts](review-verdicts.md) slice 2 (PR 254) and the port of the refactor check change the same skills. Whichever merges second merges `master` first.
- `AGENTS.md` is at 199 lines, with a limit of under 200. The new text replaces the old in place, with no line added.

## Results

Live-procedure results, recorded after merge.
