---
spec: docs/specs/usage-handoff.md
---

# usage-handoff: handoff

This repository is public: no secrets, addresses or account IDs here.

## Plan

Reviewed 2026-12-26 by the main session. A port of ai-bootstrap's `usage-handoff`; read the named template PRs for the code. All tests are unit tier (`node:test`) in `describe("usage-handoff")`, with each `AC-n:` title written out. AC-7 and AC-8 go in `harness/handoffs-cli.test.js`, the rest in `harness/usage-handoff.test.js`. Each slice adds its ledger rows and updates the index row.

### Slice 1 (AC-1, AC-2, AC-3, AC-6; template 111, 114)

- `.claude/hooks/lib/usage.cjs` holds the file paths and which windows are valid; `statusline.cjs` and `usage-watch.cjs` use it. The hook reads the Limits row with its own regex, because `harness/helpers.js` needs `yaml`.
- `run.sh`, `settings.json` (no matcher, timeout 10), `.gitignore`, `.claude/rules/hooks.md`, `docs/setup.md` (Machines), and `AGENTS.md` (Limits, Hooks).
- `harness/hooks.test.js`: eight hooks, nine registrations.

### Slice 2 (AC-4, AC-5; template 112)

- `harness/handoffs.js`: in `checkFile`, after the frontmatter check, `spec: none` tests only `/^Now:[ \t]*\S/m` in Next session and returns.
- `docs/handoffs/_template.md`: the `Now:` line, and one sentence on `spec: none`.
- `AGENTS.md` Sessions: add the `Now:` rule and the usage threshold to the "Hand off when" line. Keep `PR is open`, `summarized` and `half the window`, which `session-per-slice` AC-3 pins. Make room by dropping "Package details are in …" from the intro; Conventions names both files.

### Slice 3 (AC-7, AC-10; template 113)

- `scripts/handoffs.mjs`: only the `open:` lines, with its own small frontmatter and section reader. Here `git` in `scripts/merge-tree.mjs` takes `git(...args)`, not an array.
- `.claude/skills/resume/SKILL.md`: the description starts with `Use when`; Report has Risks and `exact commands`; write origin/master without backticks.
- `harness/skills.test.js`: `resume` in `EXPECTED`, and eight becomes nine in five places. `package.json`: the `handoffs` script.
- `AGENTS.md`: a Skills row and the command. Make room in Commands (the second `docs/testing.md` link), Sessions (`claude --worktree`, kept in Guardrails) and the Architecture intro.

### Slice 4 (AC-9; template 119, 121, part of 124)

- `harness/handoffs.js`: a finished spec returns only `spec is <status>; delete this handoff`.
- List the finished handoffs again: the spec names five, but `about-bio.md` and `projects-in-progress.md` have finished since (seven, about 350 lines, so watch the 600 cap). Read them in full, delete them, and move open follow-ups to the PR's Risks: the dead guard step in `pr-conflicts.yml`, and the file listing that `spec-evidence.js` and `spec-slices.js` repeat.
- `docs/specs/README.md`, workflow step 6: the same PR deletes the handoff.
- `harness/session-per-slice.test.js` AC-1: drop the check that this spec's own handoff exists. Sam agreed on 2026-12-26 (Decisions in the spec); it clashes with AC-9 once `session-per-slice` is `implemented`.

### Slice 5 (AC-8; the rest of template 124)

- `scripts/merge-tree.mjs`: add `addsNothing(base, baseTree, ref)` with `--allow-unrelated-histories`; leave the other exports alone.
- `scripts/handoffs.mjs`: the `cleanup:` lines, computed before anything is printed. Test an orphan branch too: this repo has `gh-pages`.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-ikuobu | #324 |
| 2   | in review   | claude/project-thread-f26dn4 | #326 |
| 3   | not started |                              |      |
| 4   | not started |                              |      |
| 5   | not started |                              |      |

## Next session

Start line: `Build slice 3 of docs/specs/usage-handoff.md`, in a new session from the latest `master`, after slice 2's PR has merged.

Now: branch: a new one from origin/master once slice 2 has merged, uncommitted none, last `npm run check` passed, next action: set slice 2's row to merged, then write slice 3's failing tests (AC-7, AC-10).

Read: slice 3 in the plan, and template PR 113. AC-6 is a live check on a local Pro or Max session; it doesn't block slice 3.

Lessons:

- `AGENTS.md` is at 17,976 of 18,000 bytes and 198 lines (the limit is under 200), so slice 3 has to make its room first.
- `checkHandoffs()` requires a `Now:` line only with `spec: none`, so `npm run handoffs` must cope with a handoff that has none (`Now: none`).
- A `Now:` line starts its line and has its text on the same line.
- `hooks` AC-10 needs a Limits row for every hook with a timeout.
