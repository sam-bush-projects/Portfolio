---
status: implemented
phase: harness
packages: [root]
---

# cross-pr-conflicts: warn when two open PRs conflict

## Problem

GitHub only checks each PR against `master`. Two open PRs that edit the same lines (the spec index, `docs/template-sync.md`, `AGENTS.md`) both look fine until one merges, and then the other needs a fix. `merge-master-before-push` doesn't help, because `master` doesn't hold the other open PRs yet. The maintainer runs several threads at once and wants these conflicts named while both PRs are still open. Ported from the template's `cross-pr-conflicts` spec (sam-bush-projects/ai-bootstrap#49 and #54), with the lessons of job-alerts' port.

## Scope

In:

- `scripts/pr-conflicts.mjs`: simulates merging this branch with each open PR, with local git only.
- `open-pr` runs it before every push and lists what it finds under the PR's Risks.
- A CI workflow that checks every pair of open PRs and keeps one comment on each PR that conflicts.

Out:

- Resolving conflicts: `conflict-autofix` already does that, once a PR conflicts with `master`.
- The template's slice 3, a merge queue: already on here.
- Two PRs that merge cleanly but break each other's tests: the merge queue catches these.
- Rebasing onto, or editing, the other PR: never. The human picks the merge order.

## Behaviour

### Differences from the template

- **No `npm run` script**, as in `template-sync`: the command is `node scripts/pr-conflicts.mjs`. A `package.json` change counts as a change to the live site.
- **`AGENTS.md` doesn't change.** It is 2 bytes under its cap, and only `open-pr` and CI run this command. The detail goes in `.claude/rules/pr.md`.
- **CI runs wait in line; none is cancelled.** The template cancels older runs, and `npm run pr:queue` can refuse a PR with a cancelled check. (Same as job-alerts.)
- **PRs from forks are left out.** This repo is public, and a fork's file names are untrusted text that would end up in an agent's context or a bot's comment.
- **A shared `scripts/merge-tree.mjs`** holds the simulated merge, used by `conflict-autofix.mjs` too. This is the part of sam-bush-projects/ai-bootstrap#67 that is missing here.

### The command

`node scripts/pr-conflicts.mjs [--head <ref>] <ref>...` uses `git merge-tree --write-tree` (git 2.38 or later), so it changes no file, index or ref. `--head` defaults to `HEAD`, and the output says `HEAD` either way. `origin/pr/<n>` is shown as `#<n>`, any other ref by its name. A ref given twice is checked once. For each ref:

1. Already contained in `--head` (this branch's own PR): skipped silently.
2. Conflicts with `origin/master`: reported as skipped and not counted, because GitHub already shows it.
3. Otherwise it is merged with `--head` in memory.

| Case                               | stdout                                                                                                                     | Exit |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---- |
| No refs                            | `pr-conflicts: no open PRs to check`                                                                                       | 0    |
| No conflicts                       | `pr-conflicts: no conflicts (open PRs checked: <m>)`                                                                       | 0    |
| Conflicts                          | `pr-conflicts: HEAD conflicts with #<n> in <path>, <path>` per PR, then `pr-conflicts: conflicts with <k> of <m> open PRs` | 1    |
| Skipped (step 2), before the above | `pr-conflicts: #<n> conflicts with origin/master (GitHub shows it), skipped`                                               |      |
| Wrong use, unknown ref, git error  | nothing; one `pr-conflicts:` line on stderr                                                                                | 2    |

### `open-pr`

Step 7 runs it just before `git push`, and every later push goes through step 7 again:

```bash
gh api 'repos/{owner}/{repo}/pulls?state=open&base=master&per_page=100' --jq '.[] | select(.head.repo.full_name == .base.repo.full_name) | .number'
git fetch origin +refs/pull/<n>/head:refs/remotes/origin/pr/<n> ...
node scripts/pr-conflicts.mjs origin/pr/<n> ...
```

- No open PRs: skip the other two commands.
- Exit 0: push.
- Exit 1: push anyway. List each conflict under the PR's Risks (`Conflicts with #<n> in <paths>. Whichever merges second merges master again.`) and name the PRs in the report. It doesn't stop `npm run pr:queue` either.
- Exit 2, or a failed `gh` or `git fetch`: push, and list the error under Risks as a skipped check.

### CI

`.github/workflows/pr-conflicts.yml` runs `pr-conflicts.mjs --all --json` over the open PRs into `master`. That mode checks every pair, leaves out PRs that conflict with `master` and pairs where one PR contains the other, and prints `{"mainConflicts": ["12"], "comments": {"14": "<markdown>"}}`. The workflow then:

- creates or edits one comment, starting `<!-- pr-conflicts -->`, on each PR in `comments`: a table of the other PRs and the files;
- edits that comment to `No conflicts with other open PRs.` once the PR has none. A PR that never conflicted gets no comment. If the PR now conflicts with `master`, it wasn't checked, and the comment says so;
- is never a required check, and never goes red because of a conflict.

## Acceptance criteria

- **AC-1:** Given a temp git repo with `origin/master` and branches `head`, `pr/1` (edits the same line of `docs/specs/README.md` as `head`) and `pr/2` (edits another file), when `pr-conflicts.mjs --head head pr/1 pr/2` runs, then stdout has `pr-conflicts: HEAD conflicts with pr/1 in docs/specs/README.md` and `pr-conflicts: conflicts with 1 of 2 open PRs`, it exits 1, and `git status --porcelain` and `git for-each-ref` are unchanged. With `pr/2` only, it prints `pr-conflicts: no conflicts (open PRs checked: 1)` and exits 0. Proof: `harness/pr-conflicts.test.js`
- **AC-2:** Given the same repo, when the refs are special cases, then a ref already in `head` is not counted; a ref that conflicts with `origin/master` prints `conflicts with origin/master (GitHub shows it), skipped` and is not counted; `pr/1` given twice counts once; `refs/remotes/origin/pr/7` is shown as `#7`; no refs prints `pr-conflicts: no open PRs to check` and exits 0; an unknown ref or option prints one `pr-conflicts:` line on stderr, nothing on stdout, and exits 2. Proof: `harness/pr-conflicts.test.js`
- **AC-3:** Given the docs, when the test reads them, then `open-pr` step 7 has the three commands above before `git push -u origin <branch>`, says that a conflict goes under Risks and stops neither the push nor the queue, and that exit 2 is a skipped check; and `.claude/rules/pr.md` names `scripts/pr-conflicts.mjs`. Proof: `harness/pr-conflicts-docs.test.js`
- **AC-4:** Given a temp repo where `pr/1` and `pr/2` conflict in `a.md`, `pr/3` merges cleanly with both and `pr/4` conflicts with `origin/master`, when `pr-conflicts.mjs --all --json pr/1 pr/2 pr/3 pr/4` runs, then it exits 0, `mainConflicts` is `["pr/4"]`, and `comments` has only `pr/1` and `pr/2`, each starting with `<!-- pr-conflicts -->` and with a table row naming the other PR and `a.md`. A path containing `|` is escaped in the cell, and a pair where one PR contains the other is left out. Proof: `harness/pr-conflicts.test.js`
- **AC-5:** Given `.github/workflows/pr-conflicts.yml`, when the test reads it, then it runs on `pull_request` into `master` (`opened`, `synchronize`, `reopened`, `ready_for_review`, `closed`); its concurrency group has `queue: max` and no `cancel-in-progress: true`; its permissions are only `contents: read` and `pull-requests: write`; it checks out the default branch, so no PR's code runs; it lists no fork PR, and skips the comment step for an event from a fork; it runs no `npm` or `npx` command; and `.github/rulesets/master.json` doesn't require it. Proof: `harness/pr-conflicts-docs.test.js`
- **AC-6:** Given slice 2 is merged, when two scratch PRs add different text to the same new file under `docs/` and a third adds another file, then both conflicting PRs get one comment naming each other and the file, the third gets none, and no run is cancelled; when the first is closed, the second's comment changes to `No conflicts with other open PRs.` Close all three and delete their branches after. Live procedure, after merge.

## Slices

| #   | ACs              | What ships                                                                                                                            | Est. core lines |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: `pr-conflicts.mjs` compares this branch with every open PR, and `open-pr` runs it before every push (template #49). | 400             |
| 2   | AC-4, AC-5, AC-6 | The CI check: `--all --json`, and the `pr-conflicts` workflow that keeps one comment on each conflicting PR (template #54).           | 330             |

Slice 1 includes this spec, about 110 lines. The helper ships with it because it is the code slice 1 needs, moved out of `conflict-autofix.mjs`.

## Open questions

- Should a conflict stop the push? Default: no. Most are table rows that the second PR fixes in minutes, and stopping would stall parallel threads.
- Should the CI check go red on a conflict? Default: no. Only the merge order fixes it, and a red check would stop `npm run pr:queue` for both PRs.

## Decisions

- 2026-12-26: Approved as written by Sam, with the default of both open questions.

## Dependencies

- `merge-master-before-push` and `pr-loop` (`open-pr`), `agent-queue` (why no run may be cancelled), `conflict-autofix` (its merge simulation moves to the shared helper).

## Results

- **AC-6, 2026-12-26: passed**, right after #286 merged, with scratch PRs #287, #288 (different text in the same new file) and #289 (another file).
  - The three runs started within three seconds, waited in line and all finished green: [51925881770](https://github.com/sam-bush-projects/Portfolio/actions/runs/51925881770), [51925884310](https://github.com/sam-bush-projects/Portfolio/actions/runs/51925884310) and [51925887069](https://github.com/sam-bush-projects/Portfolio/actions/runs/51925887069).
  - #287 and #288 each got one comment, naming the other PR and `docs/scratch/conflict-check.md`. #289 got none.
  - After #287 was closed, the comment on #288 changed to `No conflicts with other open PRs.`
  - All three PRs are closed. The cloud session was refused (HTTP 403) when it deleted their branches, so the maintainer deletes `scratch/pr-conflicts-1` to `-3`.
