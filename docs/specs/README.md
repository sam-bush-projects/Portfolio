# Specs

Every feature and harness layer starts as a spec. Its acceptance criteria become tests, and the tests drive the code. **Only `approved` specs are implemented.**

The default branch is `main`; it was called `master` until December 2026. Specs and retros from before still say `master`: read it as `main`.

## Workflow

1. Copy [\_template.md](_template.md) to `docs/specs/<slug>.md` (lowercase, hyphenated), with `status: draft`.
2. Draft it. Every open question gets a default answer and an options table ([evidence.md](../evidence.md)); `checkSpecEvidence()` in `harness/spec-evidence.js` checks it in `npm run check`.
3. A human approves it. Set `status: approved` and add a dated line under Decisions. Add the spec to the index below in slug order, on one line with no padding, so that two PRs that each add a spec rarely conflict.
4. Write failing tests, one per criterion (see Test naming), and show that they fail.
5. Implement until `npm run check` passes.
6. Set `status: implemented`, record live-procedure results in the spec's Results section, and delete its handoff in the same PR (also for `superseded`); git history keeps it. First move each lesson in it that still applies to the rule, skill or package `AGENTS.md` it belongs in, and each open follow-up to another open handoff (or a new one with `spec: none`). If a live procedure can only run after merge, keep `approved` and mark the index row "approved (AC-n pending after merge)" until the result is in.
7. A spec built in slices keeps `approved` and marks the criteria of slices not built yet in its index row, for example "approved (AC-6 to AC-10 pending, slice 2)". `harness/specs.test.js` skips the proof check for criteria marked pending.

## Acceptance criteria

- Number them `AC-1`, `AC-2`, … in order. Never renumber: strike through a dropped criterion (`~~AC-4~~`) instead of reusing its number.
- Write each as a `- **AC-n:**` bullet in Given / When / Then form, with an observable value: an exit code, an output line, a status code, a rendered text.
- Cover failure paths, not only the happy path.
- End each criterion with either:
  - `Proof: <test file>` in backticks: the test that proves it; or
  - `Live procedure`: something only a human or a live system can check (a CI run, a GitHub setting). Give the exact commands and the expected output. The results go in Results.

## Slice rules

- Every spec has a `## Slices` table after its criteria, with the columns `#`, `ACs`, `What ships` and `Est. core lines`. One slice is one PR.
- Every criterion that isn't struck through is in exactly one slice. `ACs` lists each one (`AC-1, AC-2`), never a range.
- Slice 1 is the **walking skeleton**: the thinnest path that touches every part the spec needs. Its `What ships` starts with `Walking skeleton:`.
- Core lines are additions plus deletions, ignoring whitespace-only changes, `package-lock.json` and `test-support/fixtures/`.
- The limits are rows in the `AGENTS.md` Limits table. `Core lines per slice` is the target: no slice is estimated over it. `Core lines per slice, hard cap` is the stop for a built slice: `npm run slice:size` measures it and `open-pr` stops over it. `Acceptance criteria per slice` caps the criteria.
- `checkSpecSlices()` in `harness/spec-slices.js` checks the tables in `npm run check`. Specs older than these rules are exempt by name (`LEGACY_UNSLICED`).

### Size signs

Judge a slice by its shape before its line count. One that shows a sign is split or merged, or the plan or PR says why it stays.

Too big:

- **Two intents:** it ships two behaviours a user would ask for separately (for example create and update).
- **Wide context:** it changes more than 4 source files outside tests and docs, or files in two unrelated areas.
- **Generic helper inside the slice:** it builds a general utility that other slices would want. Give the helper its own slice.
- **Heavy test setup:** a test needs more than 3 fakes of external dependencies (database, network, a service) at once.

Too small:

- **Pass-through:** it adds code that only forwards, with no criterion of its own. Merge it into the slice that uses it.
- **Copied boilerplate:** the same validation or mapping is repeated in several small files. Group it.

## Test naming

Put a spec's tests in `describe("<spec-slug>")`, with each test named `it("AC-n: …")`. Then `grep -rn "AC-3:"` finds the proof, and the harness test (`harness/specs.test.js`) checks that each named proof file contains its `AC-n:` and the slug.

## Statuses

| Status        | Meaning                                                    |
| ------------- | ---------------------------------------------------------- |
| `draft`       | Being written; not to be implemented.                      |
| `approved`    | A human approved it (dated under Decisions). Implement it. |
| `implemented` | Every criterion is proven by a test or a recorded result.  |
| `superseded`  | Replaced. Say by which spec at the top.                    |

## Index

<!-- prettier-ignore -->
| Spec | Phase | Packages | Status |
| --- | --- | --- | --- |
| [about-bio](about-bio.md) | feature | frontend | implemented |
| [agent-commits](agent-commits.md) | harness | root | implemented |
| [agent-queue](agent-queue.md) | harness | root | implemented |
| [analytics-consent](analytics-consent.md) | feature | root, frontend | approved (AC-9, AC-10, AC-11 pending, slice 3) |
| [api-rate-limit](api-rate-limit.md) | feature | backend | implemented |
| [approval-rules](approval-rules.md) | harness | root | approved (AC-5 pending after merge) |
| [backend-image](backend-image.md) | feature | root, backend | approved (AC-6, AC-7 pending; AC-8 after merge) |
| [blog-editorial-style](blog-editorial-style.md) | feature | frontend, backend | implemented |
| [blog-post-pages](blog-post-pages.md) | feature | frontend | implemented |
| [commit-conventions](commit-conventions.md) | harness | root | implemented |
| [compose-restart](compose-restart.md) | feature | root | approved (AC-2 pending after merge) |
| [conflict-autofix](conflict-autofix.md) | harness | root | implemented |
| [connected-tools](connected-tools.md) | harness | root | implemented |
| [context-budget](context-budget.md) | harness | root | implemented |
| [cross-pr-conflicts](cross-pr-conflicts.md) | harness | root | implemented |
| [desktop-look](desktop-look.md) | feature | root, frontend | implemented |
| [evidence-based-recommendations](evidence-based-recommendations.md) | harness | root | implemented |
| [fast-feedback](fast-feedback.md) | harness | root, frontend, backend | implemented |
| [frontend-image](frontend-image.md) | feature | root, frontend | implemented |
| [grill-me](grill-me.md) | harness | root | approved (AC-9 pending after merge) |
| [guardrails](guardrails.md) | harness | root | implemented |
| [hooks](hooks.md) | harness | root | implemented |
| [image-pipeline](image-pipeline.md) | feature | root | approved (AC-10, AC-11 pending) |
| [k8s-deploy](k8s-deploy.md) | feature | root, backend | approved (AC-10 pending after merge) |
| [k8s-hardening](k8s-hardening.md) | feature | root | implemented |
| [lan-address](lan-address.md) | feature | root | implemented |
| [learning-loop](learning-loop.md) | harness | root | implemented |
| [merge-master-before-push](merge-master-before-push.md) | harness | root | approved (AC-5 pending after merge) |
| [model-selection](model-selection.md) | harness | root | implemented |
| [pr-hygiene](pr-hygiene.md) | harness | root | approved (AC-5 pending after merge) |
| [pr-loop](pr-loop.md) | harness | root | implemented |
| [pre-push-review](pre-push-review.md) | harness | root | approved (AC-10 pending after merge) |
| [project-memory](project-memory.md) | harness | root, frontend, backend | implemented |
| [projects-in-progress](projects-in-progress.md) | feature | root, frontend | implemented |
| [public-cutover](public-cutover.md) | feature | root | implemented |
| [refactor-step](refactor-step.md) | harness | root | implemented |
| [retro-collect-accuracy](retro-collect-accuracy.md) | harness | root | implemented |
| [retro-review-rounds](retro-review-rounds.md) | harness | root | implemented |
| [review-verdicts](review-verdicts.md) | harness | root | approved (AC-13 pending after merge) |
| [session-per-slice](session-per-slice.md) | harness | root | approved (AC-6 pending after merge) |
| [setup-check](setup-check.md) | harness | root | implemented |
| [skills](skills.md) | harness | root | implemented |
| [specs-first](specs-first.md) | harness | root | implemented |
| [subagents](subagents.md) | harness | root | implemented |
| [tailscale-oidc](tailscale-oidc.md) | feature | root | implemented |
| [template-sync](template-sync.md) | harness | root | approved |
| [test-pyramid](test-pyramid.md) | harness | root, frontend, backend | implemented |
| [usage-handoff](usage-handoff.md) | harness | root | approved (AC-6 pending after merge) |
| [vertical-slices](vertical-slices.md) | harness | root | implemented |
| [work-image-links](work-image-links.md) | feature | root, frontend | implemented |
| [work-projects](work-projects.md) | feature | root, frontend | implemented |
