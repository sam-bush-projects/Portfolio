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

## Risks

<!-- Slice size over target (why it is one slice); skipped checks and manual steps; reviewer should-fix findings not fixed here, each with a reason or follow-up; human-only steps with exact commands. "None" where empty. -->

None

## Reviewer checklist

- [ ] The spec is approved and linked above.
- [ ] Every AC has a test or a recorded live procedure.
- [ ] No test was weakened, skipped or edited to pass.
- [ ] Docs are updated (`AGENTS.md`, spec index).
- [ ] No secrets in the diff.
- [ ] Every check has finished and is green before merging.

A human merges this PR. Agents never merge, approve or enable auto-merge.
