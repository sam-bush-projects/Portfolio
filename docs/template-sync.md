# Template sync

Which template PRs have been ported here (spec: [template-sync](specs/template-sync.md)); `node scripts/template-sync.mjs` lists the ones with no row.

Upstream: sam-bush-projects/ai-bootstrap
Since: 2026-12-13

| Template PR | Status  | Port | Notes                                                                           |
| ----------- | ------- | ---- | ------------------------------------------------------------------------------- |
| #19         | adapted | #193 |                                                                                 |
| #20         | skipped |      | Template-only record: the pr-loop AC-9 result.                                  |
| #21         | adapted | #193 |                                                                                 |
| #22         | adapted | #207 |                                                                                 |
| #23         | skipped |      | Template-only record: the setup-check AC-7 result.                              |
| #24         | adapted | #198 |                                                                                 |
| #25         | skipped |      | Template-only record: the guardrails, hooks and MCP live results.               |
| #26         | skipped |      | Template decisions; its token-file exception would loosen the rule here.        |
| #27         | adapted | #202 |                                                                                 |
| #28         | adapted | #194 |                                                                                 |
| #29         | adapted | #195 |                                                                                 |
| #30         | adapted | #201 |                                                                                 |
| #31         | adapted | #203 |                                                                                 |
| #32         | adapted | #193 |                                                                                 |
| #34         | skipped |      | Deferred by `vertical-slices` (Out): no feature here has a domain module yet.   |
| #35         | skipped |      | Template-only record: the vertical-slices AC-12 result.                         |
| #36         | skipped |      | Template-only record: the pre-push-review AC-10 result.                         |
| #37         | skipped |      | Template-only docs: fixes to its learning-loop and example specs.               |
| #38         | adapted | #191 |                                                                                 |
| #39         | skipped |      | Template-only record: the agent-commits AC-5 result.                            |
| #40         | skipped |      | Template-only: the agent-setup spec for bootstrapping new repos.                |
| #41         | skipped |      | Spec only (`merge-main-before-push`): ported with its first code slice.         |
| #42         | adapted | #240 |                                                                                 |
| #43         | adapted | #201 |                                                                                 |
| #44         | skipped |      | Template-only: `bootstrap.md` for bootstrapping new repos.                      |
| #45         | skipped |      | Template-only record: the agent-setup live results.                             |
| #46         | adapted | #202 |                                                                                 |
| #47         | skipped |      | Spec only (`cross-pr-conflicts`): ported with its first code slice.             |
| #48         | adapted | #267 | `template-sync` slice 1.                                                        |
| #49         | adapted | #283 | `cross-pr-conflicts` slice 1.                                                   |
| #50         | skipped |      | Spec only (`conflict-autofix`): ported with its first code slice.               |
| #52         | adapted | #284 | `session-per-slice` slice 1.                                                    |
| #53         | adapted | #201 |                                                                                 |
| #54         | adapted | #286 | `cross-pr-conflicts` slice 2.                                                   |
| #55         | adapted | #291 | `session-per-slice` slice 2.                                                    |
| #56         | adapted | #269 | `template-sync` slice 3.                                                        |
| #57         | skipped |      | Spec only (`context-budget`): ported with its first code slice.                 |
| #58         | skipped |      | Spec only (`conflict-autofix`): ported with its first code slice.               |
| #59         | skipped |      | Template-only docs: the bootstrap prompt.                                       |
| #60         | skipped |      | Spec only (`commit-conventions`): ported with its first code slice.             |
| #61         | adapted | #226 |                                                                                 |
| #62         | skipped |      | Spec only (`usage-handoff`): ported with its first code slice.                  |
| #63         | skipped |      | Spec only (`evidence-based-recommendations`): ported with its first code slice. |
| #65         | adapted | #199 |                                                                                 |
| #66         | adapted | #268 | `template-sync` slice 2.                                                        |
| #67         | skipped |      | Its spec changes are already here; its helper ships with #49.                   |
| #68         | skipped |      | Template-only record: its merge queue is on.                                    |
| #69         | adapted | #212 |                                                                                 |
| #70         | skipped |      | Its settings were removed again in #74; its hand-off rule comes with #52.       |
| #71         | skipped |      | Spec only (`model-selection`): ported with its first code slice.                |
| #72         | skipped |      | Spec only (`agent-queue`): ported with its first code slice.                    |
| #73         | adapted | #282 | `model-selection` slice 1.                                                      |
| #74         | adapted | #228 |                                                                                 |
| #75         | adapted | #205 |                                                                                 |
| #76         | skipped |      | Template-only: a scratch file for the `conflict-autofix` live test.             |
| #79         | skipped |      | Template-only: a scratch file for the `conflict-autofix` live test.             |
| #80         | adapted | #216 |                                                                                 |
| #81         | skipped |      | Template-only: removes a `conflict-autofix` scratch file.                       |
| #82         | adapted | #216 |                                                                                 |
| #83         | skipped |      | Template-only record: the `conflict-autofix` live test.                         |
| #84         | adapted | #215 |                                                                                 |
| #85         | skipped |      | This repo's own `conflict-autofix` tests already cover what it adds.            |
| #86         | adapted | #234 |                                                                                 |
| #87         | adapted | #224 |                                                                                 |
| #88         | adapted | #210 |                                                                                 |
| #89         | skipped |      | Template-only record: the `context-budget` live check.                          |
| #90         | adapted | #245 |                                                                                 |
| #91         | adapted | #248 |                                                                                 |
| #93         | adapted | #253 |                                                                                 |
| #94         | adapted | #254 |                                                                                 |
| #95         | adapted | #258 | `refactor-step` slice 2; slice 3 is PR 266.                                     |
| #96         | adapted | #262 |                                                                                 |
| #98         | skipped |      | Template-only record: the `review-verdicts` live check.                         |
| #99         | adapted | #261 |                                                                                 |
| #100        | skipped |      | PR 253 here already compares with the merge base.                               |
| #101        | adapted | #265 |                                                                                 |
| #102        | skipped |      | The gaps were found in PR 254 here, which already closes them.                  |
| #103        | adapted | #262 |                                                                                 |
| #104        | adapted | #292 | Rules only. `retro-collect-accuracy` (spec only): ported with its first slice.  |
| #105        | adapted | #293 | `setup-check` slice 3.                                                          |
| #106        | adapted | #306 | `retro-collect-accuracy`.                                                       |
| #107        | skipped |      | Template-only record: the `retro-collect-accuracy` live check.                  |
| #108        | adapted | #311 | `commit-conventions` slice 1. The retro flag it changes already works here.     |
| #109        | adapted | #317 | `commit-conventions` slice 2. The check is not required here.                   |
| #110        | skipped |      | It names `pr-title` as a required check; here it is not required.               |
| #111        | adapted | #324 | `usage-handoff` slice 1.                                                        |
| #112        | adapted | #326 | `usage-handoff` slice 2.                                                        |
| #113        | adapted | #327 | `usage-handoff` slice 3.                                                        |
| #114        | adapted | #324 | `usage-handoff` slice 1. A wording fix to the same hook.                        |
| #115        | adapted | #310 | `evidence-based-recommendations` slice 1.                                       |
| #116        | adapted | #312 | `evidence-based-recommendations` slice 2.                                       |
| #117        | adapted | #314 | `evidence-based-recommendations` slice 3.                                       |
| #118        | adapted | #307 | `review-verdicts` fix: the whole parser, with its AC-6 and AC-7 tests.          |
| #119        | adapted | #328 | `usage-handoff` slice 4.                                                        |
| #120        | adapted | #320 | `review-verdicts` fix: the parser again, with its AC-6 and AC-7 tests.          |
| #121        | adapted | #328 | `usage-handoff` slice 4: the workflow step.                                     |
| #123        | skipped |      | Template-only record: the commit-conventions AC-7 result.                       |
| #124        | adapted | #330 | `usage-handoff` slice 5; the check on finished handoffs is in slice 4 (#328).   |
| #125        | skipped |      | Template-only record: the usage-handoff AC-6 result.                            |
| #126        | adapted | #321 | `approval-rules` fix: `open-pr` step 16 reads the comments on the PR.           |
| #127        | skipped |      | The harness tests here use `node:test`, which has no time limit by default.     |
| #128        | adapted | #323 | `evidence-based-recommendations` fix: what may stand above `None open.`         |
| #129        | skipped |      | Already on Node 26 here.                                                        |
| #130        | adapted | #333 | `review-verdicts` fix: HTML blocks and empty bullets, with the AC-6 tests.      |
| #131        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #132        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #133        | adapted | #334 | `review-verdicts` fix: comments that outlive their block, with the AC-6 tests.  |
| #134        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #135        | adapted | #335 | `review-verdicts` fix: inline HTML as Markdown reads it, with the AC-6 tests.   |
| #136        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #138        | adapted | #342 | Lessons only; its retro, log rows and `retro-collect-week` spec stay there.     |
| #140        | skipped |      | Already here: `--until`, and `retro.yml` covers the last full calendar month.   |
| #141        | adapted | #344 | `retro-review-rounds`. Rounds came from bot comments here.                      |
| #144        | skipped |      | Already here: #346 moved `minimatch` to 11.0.33.                                |
| #145        | skipped |      | Template-only record: the `retro-collect-week` AC-5 result.                     |
| #146        | adapted | #349 | `retro-review-rounds`: `1 round`. Its double-backtick fix came with #344.       |
| #147        | adapted | #345 | The newline rule only. `docs/setup.md` already has the `--no-use` command.      |
| #148        | adapted | #347 | `cross-pr-conflicts` slice 3: the ref fetch only. Runs already wait in line.    |
| #149        | skipped |      | Already here: `open-pr` step 3. No step here notes a fix round in the handoff.  |
| #150        | adapted | #350 | `retro-review-rounds`: two AC-1 cases only. The pattern came with #349.         |
| #151        | skipped |      | Already here: each step names `Now:` once. No comment says `jq` is not needed.  |
| #152        | adapted | #353 | `grill-me` slice 2. A vague request that isn't a new idea still gets the hint.  |
| #153        | skipped |      | Not ported, by its own spec: `harness-eval` measures the template.              |
| #154        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #155        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #156        | skipped |      | Not ported, by its own spec: the `harness-eval` pilot measures the template.    |
| #157        | skipped |      | Here via Dependabot, which also brings `typescript-eslint` 8.79. Rest is pnpm.  |
