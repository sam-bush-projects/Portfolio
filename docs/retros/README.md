# Retros

The harness learns from its own mistakes once a month. Spec: [learning-loop](../specs/learning-loop.md).

## How it works

1. On the 1st of each month, `.github/workflows/retro.yml` runs `scripts/retro-collect.mjs` for the previous month and opens a "Retro: YYYY-MM" issue. It lists each merged PR with its agent and human commits, CI runs and red runs, review rounds, bot comments and core lines, and flags the PRs that need a look. No AI model runs there.
2. A human runs the `retro` skill with the issue. The skill compares the measures the previous retro named with this month's data, asks what the human fixed or steered by hand, finds the root cause of each problem, and writes `docs/retros/YYYY-MM.md` from [the template](_template.md).
3. Small fixes (an `AGENTS.md` line, a skill step) go in the retro's own PR. Behaviour changes and new tests go through `write-spec`.
4. Each lesson is added to the log below. The retro file names the `retro:collect` column each lesson should move, which the next retro checks.

To collect the data by hand for any window:

```bash
npm run retro:collect -- --since 2026-12-08
```

A PR needs a look when a human commit follows an agent commit, CI went red more than once, it took more than 2 review rounds, or it is a follow-up PR (its title starts with `Record`, after an optional prefix such as `docs(specs):`). Agent commits are the ones authored as `noreply@anthropic.com` (`AGENT_AUTHORS` in `scripts/retro-collect.mjs`) or as the Claude GitHub App (`<number>+claude[bot]@users.noreply.github.com`, as `conflict-autofix` commits) or, in older history, with a `Claude-Session:` or `Co-Authored-By: Claude` trailer.

Human commits are the rest, except merge commits (two or more parents, such as from GitHub's "Update branch" button) and bot commits (an author ending in `[bot]@users.noreply.github.com`, such as Dependabot's). Those count in neither column. A red run is one that ended `failure`, `timed_out` or `action_required`; a `cancelled` run counts only under CI runs. Spec: [retro-collect-accuracy](../specs/retro-collect-accuracy.md).

Review rounds come from the `Reviewer (in session):` line of the PR description: `round <n>`, `<n> rounds` or `1 round`, the highest if several, and `not run` is 0. `?` (`null` in JSON) means the description states no number; it raises no flag, and the totals line says how many PRs those are. Bot comments are not review rounds. Review rounds in older retros were counted from bot comments, so they can't be compared. Spec: [retro-review-rounds](../specs/retro-review-rounds.md).

A retro never edits a test to make it pass, never weakens a guardrail without the human agreeing, and never edits an approved spec's acceptance criteria.

## Lessons log

| Date       | Lesson                                                                                                               | Encoded in                     | Link                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------- |
| 2026-12-10 | A PR that adds or removes a language needs a human CodeQL default-setup change; list it under Risks.                 | `AGENTS.md` (Pull requests)    | [2026-12](2026-12.md) |
| 2026-12-10 | Escape `\` before `\|` in Markdown table cells; CodeQL is a backstop, not the test.                                  | `AGENTS.md` (Conventions)      | [2026-12](2026-12.md) |
| 2026-12-10 | "Commit only when asked" wins over hooks or tools that ask to commit.                                                | `AGENTS.md` (Boundaries)       | [2026-12](2026-12.md) |
| 2026-12-10 | A `package.json` change ships a lockfile that `npm ci` accepts.                                                      | `AGENTS.md` (Commands)         | [2026-11](2026-11.md) |
| 2026-12-10 | A Playwright browser-install failure in CI is first an OS-support question; bump Playwright before raising timeouts. | `docs/testing.md` (end-to-end) | [2026-11](2026-11.md) |
