## What changed and why

<!-- Two to five bullets: the behaviour that changed and why. -->

-

## Spec

Spec: docs/specs/<slug>.md

Slice: <n> of <m>

## Acceptance criteria

| AC   | Proved by                                   | Status |
| ---- | ------------------------------------------- | ------ |
| AC-1 | `path/to/test` or a recorded live procedure | ✅     |

## Commands run

<!-- Each command with its result, including the last line of `npm run check`. -->

- `npm run check` →
- Refactor: <!-- <n> changes, nothing to change, undone (<reason>) or skipped (no source changed). Delete this line if the PR didn't use implement-spec -->
- Reviewer (in session): <!-- pass, round <n> of 2. Only if every changed file is Markdown under docs/: not run: <reason> -->
- Security review: <!-- pass, not needed, or accepted by <name>: <finding> -->

## Risks

<!-- Slice size over target (why it is one slice); skipped checks and manual steps; reviewer should-fix findings not fixed here, each with a reason or follow-up; human-only steps with exact commands. "None" where empty. -->

None

## Reviewer checklist

<!-- The agent ticks each item it has checked itself, and leaves the rest empty with a short reason after the item. The last one stays empty until the PR is queued. -->

- [ ] The spec is approved and linked above.
- [ ] Every AC has a test or a recorded live procedure.
- [ ] No test was weakened, skipped or edited to pass.
- [ ] Docs are updated (`AGENTS.md`, spec index).
- [ ] No secrets in the diff.
- [ ] Every check has finished and is green before merging.

Agents never merge, approve or push to `master`; they queue a PR only with `npm run pr:queue`: their own once every check is green, any other only when the human asked. Merging deploys `master` to the live site: an agent never adds `--live` on its own, only after the human heard what goes live and agreed, for this PR. A human merges any PR an agent doesn't queue.
