---
status: implemented
phase: harness
packages: [root]
---

# Check the human setup steps against GitHub

## Problem

Steps only a human can do (the ruleset, secret scanning, CodeQL, the `production` secrets, the cluster and Cloudflare setup) are spread over `AGENTS.md`, spec files, old PR bodies and a walkthrough that isn't in the repo. Nothing says which are done. On 2026-12-23 every finished deploy of `master` failed because the secret `CLOUDFLARE_TUNNEL_TOKEN` was never set, although `public-cutover` listed that step before its merge. ai-bootstrap solved this with `pnpm setup:check` and `docs/setup.md` (its `docs/specs/setup-check.md`).

## Scope

In:

- `npm run setup:check` (`scripts/setup-check.mjs`): a read-only command that compares GitHub's settings with what the repo expects.
- `docs/setup.md`: one ledger of every human-only step, with its command, how to verify it, and its state.
- `AGENTS.md` and the `retro` skill point at both.

Out:

- Changing any setting or secret. The script only reads; a human runs the ledger's commands.
- The cluster, Tailscale, Cloudflare and each machine: ledger rows that a human checks by hand.
- Running it in CI: it needs a token that can read settings, which `GITHUB_TOKEN` can't. Its own spec if wanted.
- Adding the `merge_queue` rule to `.github/rulesets/master.json`: its own PR (it amends `pr-loop` AC-7).
- The template's `is_template` check and `--no-template` flag (Portfolio isn't a template) and its required `retro` label (Portfolio's `retro.yml` uses none).

## Behaviour

**`npm run setup:check [-- --repo owner/name]`** reads GitHub through `gh api` GET calls, one page at a time. The repository defaults to the `origin` remote. It uses Node built-ins only and prints one line per result, then `setup-check: <n> ok, <n> fail, <n> skip, <n> info`.

| Line                                 | Passes when                                                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ruleset`                            | An active ruleset on the default branch has every rule in `.github/rulesets/master.json` with the same parameters, and no bypass actors. List order and extra parameters GitHub adds don't matter.                                          |
| `secret-scanning`, `push-protection` | Both are `enabled`.                                                                                                                                                                                                                         |
| `codeql`                             | CodeQL default setup is `configured`.                                                                                                                                                                                                       |
| `workflows`                          | `check`, `integration`, `e2e`, `images` and `retro` are `active`. GitHub turns off scheduled workflows in quiet public repositories, which would stop the monthly retro silently.                                                           |
| `production-secrets`                 | Every secret `images.yml` reads, except `GITHUB_TOKEN`, is set in the `production` environment or for the whole repository. The names come from `images.yml`, so a new secret there is expected at once. Only names are read, never values. |

- `ok <name>`: it matches. `fail <name>: <what differs>`: it doesn't.
- `skip <name>: <reason>`: the token may not see it, so nobody knows. It applies to HTTP 403 or 404 on the `codeql` and `production-secrets` calls, and to a field GitHub leaves out (`bypass_actors`, `security_and_analysis`). Cloud sessions always skip `production-secrets`; only a human's own `gh` can read it.
- `info`: facts that never fail. A rule on GitHub that the file doesn't have (today `merge_queue`); the opt-in `ai-review` workflow's state; and one `live-procedures` line per spec index row with criteria `pending` or `after merge`. A part of the status that names a slice is work not built yet, so it isn't listed.

| Exit | When                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Nothing fails. `skip` lines may remain, and the summary counts them.                                                            |
| 1    | At least one `fail`.                                                                                                            |
| 2    | Bad arguments, no `gh`, or any other failed call: one `setup-check:` line on stderr that names the call, and nothing on stdout. |

**Where it runs.** A human runs it where `gh` is signed in. In a local Claude session the sandbox hides the GitHub login, so the script exits 2 there; that stays as it is. In a cloud session an agent can run it.

**`docs/setup.md`** has three tables with the columns Step, Command (human), Verify and State:

- **Repository settings:** ruleset, merge queue, secret scanning, CodeQL, `ai-review`. It warns that sending `master.json` to GitHub again turns the merge queue off, because the file has no queue rule.
- **Production deploy:** each `production` secret by name, the Tailscale grant and subnet router, the namespace and its Role, public GHCR packages, and the Cloudflare tunnel and hostnames. It links [k8s-deploy](k8s-deploy.md) and [public-cutover](public-cutover.md) for detail.
- **Machines:** the sandbox packages, Node, the Playwright browser and the GitHub MCP token.

State is `done <date>`, `not done`, `not checked` or `off by choice`. Nobody guesses: a step nobody verified is `not checked`. The repository is public, so the ledger holds no addresses, token values or account IDs. Pending live procedures stay in the spec index only; the ledger points at `npm run setup:check` for them.

## Acceptance criteria

- **AC-1:** Given a stub `gh` where the ruleset, secret scanning and push protection match, with extra parameters, lists in another order and a `merge_queue` rule the file doesn't have, when `npm run setup:check` runs, then it prints `ok` for all three, an `info ruleset:` line naming `merge_queue`, and exits 0, and every `gh` call was a GET. Proof: `harness/setup-check.test.js`
- **AC-2:** Given no active ruleset on the default branch, or one with a missing rule, a different parameter or a bypass actor, or secret scanning or push protection off, when the script runs, then each problem is on its own check's `fail` line, by name, and it exits 1. Proof: `harness/setup-check.test.js`
- **AC-3:** Given `gh` is missing, the repository or rulesets call fails, or an argument is wrong, when the script runs, then stderr has exactly one `setup-check:` line naming the call or argument, stdout is empty and it exits 2. Proof: `harness/setup-check.test.js`
- **AC-4:** Given GitHub leaves out `bypass_actors` or `security_and_analysis`, when the script runs, then the affected checks are `skip` lines with the reason, never `ok`, the summary counts them, and they don't change the exit code. Proof: `harness/setup-check.test.js`
- **AC-5:** Given CodeQL default setup isn't `configured`, or one of the five workflows is disabled or missing, when the script runs, then the `codeql` or `workflows` line is `fail`, naming the state or the workflow, and it exits 1. Proof: `harness/setup-check.test.js`
- **AC-6:** Given `CLOUDFLARE_TUNNEL_TOKEN` is set neither in the `production` environment nor for the whole repository, when the script runs, then `production-secrets` is `fail` naming it and it exits 1; with every name in `images.yml` set in either place it is `ok`; on HTTP 403 or 404 from either list it is `skip`, as `codeql` is; on any other error the script exits 2. Proof: `harness/setup-check.test.js`
- **AC-7:** Given a spec index with a `pending` row, an `after merge` row, a row pending only a later slice and an `implemented` row, when the script runs, then only the first two give an `info live-procedures:` line, `ai-review` gives one `info` line with its state, and the exit code doesn't change. Proof: `harness/setup-check.test.js`
- **AC-8:** Given the docs, when the test reads them, then `docs/setup.md` has the three tables, a State in every row and a row for every secret `images.yml` reads; `AGENTS.md` lists the command, links the ledger and says a PR with a new human step adds a row; and the `retro` skill's Steps use `npm run setup:check` and record each `fail` as a finding. Proof: `harness/setup-check.test.js`
- **AC-9:** Given slice 2 is merged, when Sam runs `npm run setup:check` where `gh` is signed in, then `production-secrets` is not `skip`, and every `fail` line matches a `not done` row in `docs/setup.md`; once those are done it exits 0. Live procedure, after merge.

## Slices

| #   | ACs                          | What ships                                                                                                                      | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4       | Walking skeleton: `npm run setup:check` compares the ruleset and secret scanning with GitHub, with every result and exit code.  | 390             |
| 2   | AC-5, AC-6, AC-7, AC-8, AC-9 | The checks for CodeQL, workflows, production secrets and live procedures, and the ledger that says how to fix what they report. | 330             |

Slice 2 ships the remaining checks and the ledger together: a `fail` line is only useful with the row that says how to fix it.

## Open questions

- Should the script read the names of the `production` secrets? It can't see values, and only a human's own login can read the names. Default: yes; a missing one is what broke the deploys.
- Should a check the token can't see make the run fail? Default: no; it prints `skip`, and the summary counts it.
- The setup walkthrough isn't in the repo. Should the ledger copy its steps? Default: no; the ledger names each outcome and links the two specs, and `AGENTS.md` points at the ledger instead of the walkthrough.

## Decisions

- 2026-12-23: Spec approved with every default: the script reads the names of the `production` secrets, a check the token can't see is a `skip` and never fails the run, and the ledger links the specs instead of copying the walkthrough. By the repo owner (Sam).
- 2026-12-25: `production-secrets` also accepts a secret set for the whole repository (AC-6 amended). GitHub gives the deploy job those too, and moving the two `TS_OAUTH_*` secrets into `production` broke deploys (see Results). The cost: a workflow on another branch can read a repository secret, which `production` prevents. By the repo owner (Sam).

## Dependencies

- [pr-loop](pr-loop.md) (the ruleset file), [guardrails](guardrails.md) (secret scanning), [learning-loop](learning-loop.md) (the `retro` skill), [public-cutover](public-cutover.md) (the tunnel token).
- `agent-queue` slice 1 changes the same places in `package.json`, `AGENTS.md` and the spec index. Build slice 1 after it merges.

## Results

Live-procedure results, recorded after merge.

- **AC-9** (2026-12-25, after slice 2 merged as PR 219, run by Sam where `gh` is signed in): pass. The last run printed `setup-check: 6 ok, 0 fail, 0 skip, 11 info`.
  - The first run printed `fail production-secrets: missing TS_OAUTH_CLIENT_ID, TS_OAUTH_SECRET`. Both were set for the whole repository, so deploys worked, but not in the `production` environment. Their ledger rows said `not checked`, not `not done`, because nobody could check them before.
  - Sam added both to `production`, and the check passed. But the value of `TS_OAUTH_SECRET` was wrong, and deploys failed at the Tailscale login until it was deleted there. A second value gave the last run above, but Tailscale refused it too (HTTP 401), so two more deploys failed until it was deleted as well. The check reads names only, so it can't catch a wrong value.
  - Sam chose to keep the repository secrets, so AC-6 now accepts them (Decisions). The amended check is proven by its tests; it has not been run live yet. The ledger says to confirm the two `TS_OAUTH_*` secrets with a green deploy.
