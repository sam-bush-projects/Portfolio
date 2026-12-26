---
status: implemented
phase: harness
packages: [root]
---

# Learning loop: monthly retro from merged-PR data

## Problem

The harness has no way to learn from its own mistakes. When an agent run goes wrong today — a red CI run, a second review round, a human fixing an agent's commit, a hook lockout — nothing records it, and nobody turns it into a rule, a skill step or a test. The same mistake can repeat in the next layer or feature. This affects the repo owner, who steers every run by hand, and every agent that reads `AGENTS.md`.

## Scope

In:

- `scripts/retro-collect.mjs` and the `retro:collect` npm script: a read-only collector that summarizes the merged PRs in a date window through `gh api`;
- `.github/workflows/retro.yml`: on the 1st of each month, runs the collector for the previous month and opens a "Retro: YYYY-MM" issue. No AI model runs there;
- `.claude/skills/retro/SKILL.md`: the skill a human runs with the issue;
- `docs/retros/README.md` (how retros work and the **lessons log**) and `docs/retros/_template.md`;
- `AGENTS.md` and the skills spec updated for a fifth skill.

Out:

- **Running the first retro.** That needs you (AC-14), after merge.
- **Hook lockouts, rejected plans and chat corrections.** Nothing records them, so the skill asks you; no transcript parsing.
- **Weekly cadence.** You chose monthly (Q7). The script takes any window, so a weekly run is a cron change.
- **Charts or dashboards.** The issue is a markdown table.

## Behaviour

### Collector (`npm run retro:collect -- --since YYYY-MM-DD [--until YYYY-MM-DD] [--repo owner/name] [--json]`)

- **Window:** PRs whose `merged_at` is on or after `--since` and before the day after `--until` (default: now). Closed-unmerged PRs are left out.
- **Repo:** `--repo`, else `GITHUB_REPOSITORY`, else the `origin` remote.
- **Reads only**, through `gh api` GET calls (REST, paged with `per_page=100&page=N`):
  - `repos/{repo}/pulls?state=closed&sort=updated&direction=desc`;
  - `repos/{repo}/pulls/{n}/commits`;
  - `repos/{repo}/commits/{sha}/check-runs` for each PR commit;
  - `repos/{repo}/issues/{n}/comments` and `repos/{repo}/pulls/{n}/comments`.
- **Per PR:**
  - commits by an agent (message has a `Claude-Session:` or `Co-Authored-By: Claude` trailer) and by a human (the rest, without merge and bot commits: [retro-collect-accuracy](retro-collect-accuracy.md));
  - CI: commits with check runs, check runs in all, and red runs (`failure`, `timed_out` or `action_required`; `cancelled` was red until 2026-12-26), counted per PR commit, never per branch name;
  - review rounds: comments from the AI reviewer (`github-actions[bot]` issue comments);
  - bot comments: issue and review comments from any `Bot` account;
  - **needs a look**: a human commit after an agent commit, or more than one red run, or more than 2 review rounds.
- **Output:** markdown to stdout: a totals line, a table with one row per PR (number, title, agent/human commits, CI commits/runs/red, review rounds, bot comments, flag), then a "Needs a look" list. `--json` prints the same data as JSON.
- **Exit codes:** 0 on success (an empty window is a success, with "No merged PRs"); 2 for bad arguments, with a usage line; 1 when a `gh` call fails, naming the endpoint, with nothing on stdout. These codes hold through `npm run`.
- It never prints a token or a commit body, only titles, numbers and counts.

### Workflow (`.github/workflows/retro.yml`)

- **Triggers:** `schedule: cron "17 6 1 * *"` (06:17 UTC on the 1st) and `workflow_dispatch`.
- **Permissions:** `contents: read`, `issues: write`, `pull-requests: read`, `actions: read`. `timeout-minutes: 10`.
- **Steps:**
  1. checkout and set up Node from `.nvmrc` (the collector uses only Node built-ins, so no `npm ci`);
  2. work out last month's first and last day in a script, with no `${{ github.event.* }}` in any `run:`;
  3. run the collector to a file;
  4. if an open or closed issue titled `Retro: YYYY-MM` already exists, stop; otherwise `gh issue create` with that title and the file as its body, plus a closing line that says to run the `retro` skill.
- No `anthropics/` action, no secret other than `GITHUB_TOKEN`.

### Skill (`.claude/skills/retro/SKILL.md`)

`Use when the monthly "Retro: YYYY-MM" issue is open, or a human asks for a retro.` Sections as the other skills. Steps:

1. Read the issue, or run `npm run retro:collect -- --since <date>` for the window.
2. **Ask the human which tasks they fixed or steered by hand**: hook lockouts, rejected plans, chat corrections, commits they made. Nothing else records these.
3. For each flagged PR and each answer, find the **root cause**: the missing `AGENTS.md` rule, skill step, hook case or test, not the symptom.
4. Write `docs/retros/YYYY-MM.md` from `docs/retros/_template.md`.
5. Make small fixes (an `AGENTS.md` line, a skill step) in the retro's own PR. Send behaviour changes and new tests through `write-spec`.
6. Add each lesson to the lessons log in `docs/retros/README.md`: date, lesson, where it was encoded, link.

**Never:** edit a test to make it pass; weaken a guardrail (sandbox, permission rule, hook, limit) without the human agreeing; edit an approved spec's acceptance criteria; open the PR without the human asking.

### Docs

- `docs/retros/README.md`: what a retro is, the monthly cycle, and a **Lessons log** table with the columns `Date | Lesson | Encoded in | Link` (empty to start).
- `docs/retros/_template.md`: sections Window, Data, Steered by hand, Root causes, Changes, Lessons.
- `AGENTS.md`: Learning loop section (the cycle, the command, the skill, the log), `retro` in Skills, `retro:collect` in Commands, `docs/retros/` in Architecture, a "Retro job timeout" row in Limits, and no "Layer 11" left.
- The [skills](skills.md) spec's AC-1 ("exactly the folders `add-endpoint`, `add-page`, `open-pr` and `write-spec`") gains `retro`, with your agreement.

## Acceptance criteria

- **AC-1:** Given no `--since`, a `--since` that isn't `YYYY-MM-DD`, an `--until` before `--since`, or an unknown flag, when `npm run retro:collect` runs, then it exits 2 with a usage line on stderr, and nothing on stdout. Proof: `harness/retro-collect.test.js`
- **AC-2:** Given a `gh` that fails on one endpoint, when the collector runs, then it exits 1, stderr names that endpoint, and stdout is empty. Proof: `harness/retro-collect.test.js`
- **AC-3:** Given fixture PRs served by a fake `gh` on `PATH` (merged inside the window, merged before it, closed unmerged, and more than one page of PRs), when the collector runs, then exactly the PRs merged inside the window are reported, each with its agent and human commit counts. Proof: `harness/retro-collect.test.js`
- **AC-4:** Given a PR whose two commits have three check runs, one of them `failure`, and another PR on a branch with the same name, when the collector runs, then the first PR shows CI commits 2, runs 3, red 1, and no run is counted twice across the two PRs. Proof: `harness/retro-collect.test.js`
- **AC-5:** Given PRs with AI-reviewer comments, other bot comments and human comments, when the collector runs, then review rounds count only `github-actions[bot]` issue comments and bot comments count only `Bot` accounts. Proof: `harness/retro-collect.test.js`
- **AC-6:** Given a PR with a human commit after an agent commit, a PR with two red runs, a PR with three review rounds and a clean PR, when the collector runs, then the first three are under "Needs a look" with their reason, and the clean one isn't. Proof: `harness/retro-collect.test.js`
- **AC-7:** Given the fixtures, when the collector runs with and without `--json`, then the JSON has `window`, `repo`, `totals` and `prs`, and the markdown has the totals line, the table and the "Needs a look" list; an empty window prints "No merged PRs" and exits 0. Neither output holds a commit body or the fake token. Proof: `harness/retro-collect.test.js`
- **AC-8:** Given the fake `gh` logs every call, when the collector runs, then every call is `gh api` with no `-X`/`--method` other than `GET` and no `-f`/`-F`/`--field`/`--input`. Proof: `harness/retro-collect.test.js`
- **AC-9:** Given `.github/workflows/retro.yml`, when it is parsed, then it has the monthly `schedule` and `workflow_dispatch`, exactly the four permissions, `timeout-minutes: 10`, no `anthropics/` step, no `secrets.` other than `GITHUB_TOKEN`, no `${{ github.event` in any `run:`, runs `scripts/retro-collect.mjs`, and checks for an existing `Retro: ` issue before `gh issue create`. Proof: `harness/retro.test.js`
- **AC-10:** Given `.claude/skills/retro/SKILL.md`, when the skills tests run, then it has the standard sections; its Steps ask the human what they fixed or steered by hand, name root causes, `docs/retros/YYYY-MM.md`, the lessons log and `write-spec`; its Never forbids editing a test to pass, weakening a guardrail without agreement and editing approved criteria; and `.claude/skills/` has exactly five skills. Proof: `harness/skills.test.js`
- **AC-11:** Given `docs/retros/`, when it is read, then `README.md` has a Lessons log table with the columns `Date`, `Lesson`, `Encoded in` and `Link`, and `_template.md` has the six sections above. Proof: `harness/retro.test.js`
- **AC-12:** Given `AGENTS.md`, when it is read, then Learning loop names the workflow, the command, the skill and the lessons log; Skills lists `retro`; Commands lists `npm run retro:collect`; Architecture lists `docs/retros/`; Limits has a "Retro job timeout" row matching the workflow; and nothing says "Layer 11". Proof: `harness/retro.test.js`
- **AC-13:** Given the merged workflow, when a human runs `gh workflow run retro.yml`, then within 10 minutes an issue titled `Retro: <last month>` exists with the table, and a second run opens no second issue. Live procedure.
- **AC-14:** Given that issue, when the human runs the `retro` skill, then `docs/retros/<YYYY-MM>.md` and at least one lessons-log row land in a PR, with what the human steered by hand recorded. Live procedure.

## Open questions

None. All were decided on approval (see Decisions).

## Decisions

- 2026-12-09: Spec approved as drafted, by the repo owner.
- 2026-12-09: The [skills](skills.md) spec's AC-1 is amended from four skills to five, adding `retro` (repo owner).
- 2026-12-09: The first retro covers from 2026-12-08, when the first harness PR (#156) merged; the workflow covers one month at a time after that (repo owner).
- 2026-12-09: Agent commits are those with a `Claude-Session:` or `Co-Authored-By: Claude` trailer; all others count as human (repo owner).
- 2026-12-16: Superseded in part by [agent-commits](agent-commits.md): a commit authored as `noreply@anthropic.com` also counts as an agent commit, with or without a trailer (repo owner).

## Dependencies

- [skills](skills.md) (the skill format and its tests), [pr-loop](pr-loop.md) (the AI reviewer whose comments count as review rounds), [guardrails](guardrails.md) (the `gh` and permission rules the collector runs under).

## Results

Live-procedure results, recorded while implementing (or after merge), with the date and environment.

Recorded 2026-12-09 in a cloud session (Node 26.14.0, Claude Code 2.1.340).

| AC            | Result                                                                                                                                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-12 | ✅ `harness/retro-collect.test.js` (13), `harness/retro.test.js` (4) and the `learning-loop` AC-10 test in `harness/skills.test.js` pass; all failed before the implementation. The collector tests use a fake `gh` on `PATH` and never reach GitHub                                                                                               |
| AC-13         | ✅ 2026-12-10, run by Claude at the repo owner's request from a local WSL2 session with `gh`: `gh workflow run retro.yml` on `master` (run 48471174936) succeeded in about 1 min and opened #177 "Retro: 2026-11" with the PR table (20 PRs). A second run (48471347703) succeeded and opened no second issue; #177 is still the only one          |
| AC-14         | ✅ 2026-12-10, cloud session: the first retro ran with the human for 2026-12-08 to 2026-12-10, before any issue existed (AC-13 had not run yet). `docs/retros/2026-12.md` records what the human steered by hand (resuming after limits, stop-hook commit prompts, the #159 CodeQL Python setting) and three lessons-log rows, all in the retro PR |

Mutations: 36 of 36 turn a test of the named criterion red. They ran on a copy of the repo; files were restored from a verified backup and compared byte for byte, and the copy matched the repo.

| Criterion | Mutations                                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| AC-1      | no `--since` defaulted; unknown flag ignored; `--until` before `--since` accepted; a rolled-over date accepted; usage exit 1 |
| AC-2      | gh failure exits 0; endpoint not named                                                                                       |
| AC-3      | unmerged PRs included; `--until` ignored; first page only; `Co-Authored-By: Claude` not an agent commit                      |
| AC-4      | only `failure` is red; CI commits counted as runs                                                                            |
| AC-5      | review rounds count every bot; bot comments skip review comments                                                             |
| AC-6      | no human-after-agent flag; red threshold 2; review-round threshold 3                                                         |
| AC-7      | empty window fails; JSON drops `window`; a commit body printed                                                               |
| AC-8      | `-X POST`; a `-f` field                                                                                                      |
| AC-9      | weekly cron; `contents: write`; an `anthropics/` step; the duplicate check bypassed; event data in `run:`                    |
| AC-10     | the human isn't asked; the guardrail Never removed; `write-spec` not named                                                   |
| AC-11     | a lessons-log column dropped; a template section renamed                                                                     |
| AC-12     | Limits row 15 min; Skills row renamed; npm script changed                                                                    |

Found while implementing:

- the skill's description held `Retro: YYYY-MM` unquoted, which is invalid YAML (a colon and a space), so it is now quoted;
- the first AC-9 test only checked the lookup's position, and a bypassed duplicate check survived, so the issue step is now run with a fake `gh`;
- `2026-13-40` didn't test the date round-trip, so `2026-02-30` was added.
