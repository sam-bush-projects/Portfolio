# Specs

Every feature and harness layer starts as a spec. Its acceptance criteria become tests, and the tests drive the code. **Only `approved` specs are implemented.**

## Workflow

1. Copy [\_template.md](_template.md) to `docs/specs/<slug>.md` (lowercase, hyphenated), with `status: draft`.
2. Draft it. Every open question gets a default answer.
3. A human approves it. Set `status: approved` and add a dated line under Decisions. Add the spec to the index below.
4. Write failing tests, one per criterion (see Test naming), and show that they fail.
5. Implement until `npm run check` passes.
6. Set `status: implemented` and record live-procedure results in the spec's Results section. If a live procedure can only run after merge, keep `approved` and mark the index row "approved (AC-n pending after merge)" until the result is in.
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

| Spec                                    | Phase   | Packages                | Status                                               |
| --------------------------------------- | ------- | ----------------------- | ---------------------------------------------------- |
| [fast-feedback](fast-feedback.md)       | harness | root, frontend, backend | implemented                                          |
| [project-memory](project-memory.md)     | harness | root, frontend, backend | implemented                                          |
| [specs-first](specs-first.md)           | harness | root                    | implemented                                          |
| [test-pyramid](test-pyramid.md)         | harness | root, frontend, backend | implemented                                          |
| [subagents](subagents.md)               | harness | root                    | implemented                                          |
| [skills](skills.md)                     | harness | root                    | implemented                                          |
| [hooks](hooks.md)                       | harness | root                    | implemented                                          |
| [connected-tools](connected-tools.md)   | harness | root                    | implemented                                          |
| [pr-loop](pr-loop.md)                   | harness | root                    | implemented                                          |
| [guardrails](guardrails.md)             | harness | root                    | implemented                                          |
| [learning-loop](learning-loop.md)       | harness | root                    | implemented                                          |
| [frontend-image](frontend-image.md)     | feature | root, frontend          | implemented                                          |
| [backend-image](backend-image.md)       | feature | root, backend           | approved (AC-6, AC-7 pending; AC-8 after merge)      |
| [image-pipeline](image-pipeline.md)     | feature | root                    | approved (AC-10, AC-11 pending)                      |
| [compose-restart](compose-restart.md)   | feature | root                    | approved (AC-2 pending after merge)                  |
| [k8s-deploy](k8s-deploy.md)             | feature | root, backend           | approved (AC-10 pending after merge)                 |
| [agent-commits](agent-commits.md)       | harness | root                    | implemented                                          |
| [lan-address](lan-address.md)           | feature | root                    | draft                                                |
| [public-cutover](public-cutover.md)     | feature | root                    | approved (AC-5, AC-6 after merge)                    |
| [pr-hygiene](pr-hygiene.md)             | harness | root                    | approved (AC-5 pending after merge)                  |
| [pre-push-review](pre-push-review.md)   | harness | root                    | approved (AC-10 pending after merge)                 |
| [vertical-slices](vertical-slices.md)   | harness | root                    | implemented                                          |
| [agent-queue](agent-queue.md)           | harness | root                    | approved (AC-6 to AC-9 pending, slice 3)             |
| [setup-check](setup-check.md)           | harness | root                    | approved (AC-5 to AC-9 pending, slice 2)             |
| [conflict-autofix](conflict-autofix.md) | harness | root                    | approved (AC-10 to AC-12 pending; AC-10 after merge) |
| [k8s-hardening](k8s-hardening.md)       | feature | root                    | approved (AC-3 to AC-9 pending, slices 1 to 3)       |
