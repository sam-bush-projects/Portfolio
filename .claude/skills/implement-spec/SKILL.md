---
name: implement-spec
description: Use when a spec in docs/specs/ has status approved and a human asks to build it, or to build its next slice. Runs the five subagents for one slice, with the main session reviewing the plan.
---

# Implement a spec, one slice

You are the main session. You run the subagents, pass each its inputs and check their claims yourself.

## Read first

- The spec, with its `## Slices` table.
- `docs/handoffs/<slug>.md`, if it exists: the reviewed plan, slice states and lessons.
- `docs/specs/README.md`: the workflow, the pending list in the index and the Slice rules.
- `AGENTS.md` (in context): Subagents, Limits, Definition of done and Boundaries.
- The agents: `.claude/agents/planner.md`, `.claude/agents/test-writer.md`, `.claude/agents/implementer.md`, `.claude/agents/refactorer.md`, `.claude/agents/reviewer.md`.

## Steps

1. Check the spec's frontmatter says `status: approved`. Run `git fetch origin master`, then read the newest handoff, `docs/handoffs/<slug>.md`, on origin/master or on the branch the start line names. For an `in progress` slice, fetch its branch if it was pushed and switch to it, apply the patch the start line names, if any, and go on from the step in **Next session** instead of starting over. Otherwise run `git switch --no-track -c <branch> origin/master`.
2. Check no PR for this spec is still open, whoever opened it. This lists the open ones with their `Spec:` and `Slice:` lines (it also works in cloud sessions, where `gh pr` doesn't):

   ```bash
   gh api 'repos/{owner}/{repo}/pulls?state=open&per_page=100' --jq '.[] | [.number, .head.ref, .title, ((.body // "") | split("\n") | map(select(test("^(Spec|Slice): "))) | join(" "))] | @tsv'
   ```

   If one names `docs/specs/<slug>.md`, stop and report it: another session may already be building this slice, or the previous slice hasn't merged. Only the branch you are resuming doesn't count. Then, for each `in review` row of the handoff, find its PR (the row's number, or the branch with this spec and slice in the body), check that it merged and set the row to `merged` with its PR. If it closed unmerged, stop and report.

3. Pick one slice. With a handoff, take the `in progress` slice first, else the first `not started` one. With none, take the first in the Slices table with a criterion the index row marks pending. Live-procedure criteria alone don't count as unbuilt. If the row marks nothing pending and the spec is newly approved (none of its `AC-n:` tests exist), mark every criterion pending first (step 7 of the workflow in `docs/specs/README.md`), then take slice 1.
4. Run `planner` with the spec path for every slice when there is no handoff (for a partly built spec, name the slices left). With a handoff, use its plan: don't run `planner`, and the plan is not reviewed again. If the slice needs something the plan doesn't cover, update the plan in the file and check it as in step 5.
5. Review the plan yourself; don't wait for the human. Check that every criterion of each planned slice has a test or a live procedure, the files stay within the spec's scope, each slice is within budget, and no rule in `AGENTS.md` is broken. Answer its questions yourself, with the spec's defaults first, and put the answers in your report. Ask the human only if the plan has to change the approved spec or break a rule. When you ask, show the options in the table from `docs/evidence.md`; when the recommended option is `judgment` only, say `No data, guide or survey behind this; it is judgment.` When you made a new plan, write it and your answers to the handoff, `docs/handoffs/<slug>.md`, from `docs/handoffs/_template.md`: every slice `not started`, already merged ones `merged` with their branch and PR. The repository is public: no secrets, addresses or account IDs.
6. Run `test-writer` with the spec path, the slice and the reviewed plan.
7. Run the new tests yourself and confirm they fail for the reason its report gives.
8. Run `implementer` with the spec path, the slice, the reviewed plan and the test report.
9. Run `refactorer` once per slice, with only the spec path, the slice and the base ref, origin/master: no plan and no `implementer` report. Skip it when no source file changed (only docs or configuration text), and say so. Do not run it again after review fixes.
   - Before it, run `npm run refactor:check -- --start` and keep the hash it prints: the snapshot holds the slice's uncommitted work. Save the output of `git status --short -uall` too (`-uall` lists each file in a new folder). If `--start` fails, skip the `refactorer`, say why, and go on to the review.
   - After it, compare `git status --short -uall` with what you saved, and run `npm run check` yourself, and `npm run build` for frontend changes. Also run `npm run refactor:check -- <tree>` with the hash from before.
   - If the check or the build fails, `refactor:check` exits non-zero, a test, fixture, spec, package manifest or `backend/db/` file changed, a file outside the slice changed, or the agent hit its `maxTurns`, undo the refactor: run `npm run refactor:check -- --undo <tree>`, then `npm run check`, and go on to the review.
   - If `--undo` exits 2, it names each file it couldn't restore and why. Under `.claude/`, which sandboxed Bash can't change, restore the file with Write from the output of `git show <tree>:<path>`, then run `--undo` again. Ask the human to delete a file added there or to fix an executable bit. Never review a half-restored tree.
   - If the slice changes `scripts/refactor-check.mjs` or `.claude/hooks/lib/`, run the snapshot's version for `<tree>` and `--undo`. From the repo root: `dir=$(mktemp -d) && git archive <tree> scripts .claude/hooks/lib | tar -x -C "$dir" && node "$dir/scripts/refactor-check.mjs" <tree>` (add `--undo` before the hash to undo).
10. Take the slice's criteria off the pending list in the index; live-procedure criteria stay pending until their result is recorded. Do it yourself (`agent-scope` keeps subagents out of `docs/specs/`), and before the review: a later edit changes the reviewed tree, and `review-gate` would deny the push. In the same edit pass, set the slice's row in the handoff to `in review` with its branch, and write **Next session**: the start line, what to read, the lessons and the `Now:` line (branch, uncommitted files, last `npm run check` result, next action, and any open follow-up it already named). After the last slice, close the spec (step 6 of the workflow in `docs/specs/README.md`): in this PR when no live procedure is pending, instead of updating the handoff. Otherwise the next action is the one that closes it: mark this slice `merged`, record the live procedures, set the spec to `implemented`, then move the handoff's lessons and follow-ups and delete it.
11. Run `reviewer` with only the spec path and the base ref, origin/master: no summary, plan or reasoning.
12. Send blocking findings back to `implementer`, or to `test-writer` for test gaps, then repeat step 11. After 2 rounds that still have blocking findings, stop and ask the human.
13. Run `npm run check` and read the diff yourself, untracked files included. A report is a claim, not proof.
14. Commit the slice and open its PR through `open-pr`, without asking: the approved spec covers it. Stay on the branch from step 1 and skip that skill's branching step. Its reviewer step is already done if nothing changed since the passing review. Then, once `open-pr` has reported the PR link and CI state, end the session and give the human the start line: the next slice starts in a new one.

When the context has been summarized or passes half the window mid-slice, finish the current step, set the slice's row to `in progress` with its branch, and write in **Next session** which step comes next and a start line that ends with `from branch <branch>`. Commit the work and the handoff on that branch. If the pre-commit check can't pass yet, or a cloud session can't push because the review is still to come, save the work as a patch where the next session can read it (the same worktree, or the project's shared files) and add `continue in <path>` to the start line. Then end the session and give the human that line.

## Never

- Plan or build before the spec is `approved`, or write tests before you have reviewed the plan.
- Start a second slice in the same session.
- Give `reviewer` anything but the spec path and the base ref.
- Edit tests to make them pass, or let `implementer` or `refactorer` do it.
- Commit, push or open a PR for work that neither the approved spec nor the human's ask covers.

## Stop and report if

- The spec isn't `approved`, has no Slices table, or has no slice left to build.
- Another open PR names this spec: it may already build this slice, or be the previous one (step 2).
- The plan has to change the approved spec or break a rule.
- `test-writer` or `implementer` reports a test that looks wrong.
- An agent hits its `maxTurns`: its output is partial. Report it and ask before going on. The `refactorer` is the exception: undo it and go on (step 9).
- Blocking findings remain after 2 review rounds.

## Report

```
Spec: docs/specs/<slug>.md   Slice: <n> of <m>
Plan: reviewed; <your answers to its questions, or "no questions">
Tests: <AC list, and how each failed first>
Files changed: <list>
Refactor: <its changes, nothing to change, undone (why) or skipped (why)>
Review: <rounds, and the last verdict>
Commands run: npm run check → <result>
PR: <url, or "not opened">
Next session: <start line, or "none">
Risks: <each human-only step (secret, setting, label, live procedure), with the exact commands the human runs, or "none">
```
