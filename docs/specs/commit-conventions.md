---
status: implemented
phase: harness
packages: [root]
evidence-date: 2026-12-26
---

# commit-conventions: check commit subjects and PR titles

## Problem

`AGENTS.md` asks for "a short prefix such as `feat:`" on commits and says nothing about PR titles. Nothing checks either. Agents have kept to the prefix so far: every PR merged since 2026-12-13 has one. Length has slipped: 10 of the 147 commits in the last 57 merged PRs have a subject over 72 characters. Both texts matter, because GitHub names the squash commit on `master` after the only commit of a one-commit PR, and after the PR title otherwise. Ported from the template's spec of the same name (`sam-bush-projects/ai-bootstrap` PRs 108 and 109).

## Scope

In:

- One rule in one script, `scripts/commit-subject.mjs`.
- A `commit-msg` git hook that runs it on every commit message.
- A `pr-title` CI check that runs it on the PR title.
- The rule in `AGENTS.md` Conventions and in the `open-pr` skill.

Out:

- Renaming past commits or PRs: history stays as it is.
- Checking commit bodies, trailers, the summary's case, or scopes against a list: only the first line's shape and length are checked.
- The retro's `follow-up PR` flag: it already finds `docs(specs): record …` ([vertical-slices](vertical-slices.md) AC-14).
- Changelogs or versions made from commits: nothing here uses them.

## Behaviour

**The rule.** A commit subject or a PR title is `<type>[(<scope>)][!]: <summary>`.

- `type` is one of `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `build`, `perf`, `style`, `revert`.
- `scope` is optional: lowercase letters, digits and `-`.
- One space follows the colon, then a summary that isn't empty.
- A commit subject has at most 72 characters, a PR title at most 100.

Subjects that git writes itself pass whatever their length, in commit messages only: those starting with `Merge `, `Revert "`, `Reapply "`, `fixup! `, `squash! ` or `amend! `.

The subject is the first line that isn't blank and doesn't start with `#`. A custom `core.commentChar` isn't handled.

**Script.** `node scripts/commit-subject.mjs --file <path>` checks a commit message file, and `--title <text>` a PR title. Node built-ins only.

- Exit 0: the text passes, with no output.
- Exit 1: one line on stderr, `commit-subject: <reason>: "<subject>"`. For an unknown type the reason lists the allowed ones.
- Exit 2: wrong arguments or an unreadable file, with a `commit-subject:` usage line.

**Hook.** `.githooks/commit-msg` runs the script with `--file "$1"`, and a bad subject stops the commit. `npm install` already points git at `.githooks/`, so nobody has a new setup step. The Node lookup in `.githooks/pre-commit` moves to `.githooks/find-node.sh`, which both hooks load.

**CI.** `.github/workflows/pr-title.yml`, job `pr-title`, runs on `pull_request` (`opened`, `edited`, `synchronize`, `reopened`) with a read-only token and a 5 minute timeout. The title is untrusted text, so it reaches the script only through `env`. Dependabot's PRs are skipped: it writes its own titles, and #120 has 102 characters. The check isn't required by the ruleset, like `review-verdicts`: `npm run pr:queue` refuses a red one, and a human can still merge. Editing the title runs it again, and the newer green run clears the red one.

**Docs.** The Commits line in `AGENTS.md` names the format, the script and PR titles. `open-pr` shows the format where it writes the commit message (step 4) and where it opens the PR (step 10), with an example such as `feat(harness): check PR titles (commit-conventions 2/2)`. Slice 2 adds to step 11 that a red `pr-title` check is fixed by editing the title, with no commit, and describes the check in `.claude/rules/pr.md`.

## Acceptance criteria

- **AC-1:** Given commit subjects `feat: add x`, `fix(harness): y`, `feat!: drop z`, `docs(specs): w (slug 1/2)`, `Merge branch 'master' into x`, `Revert "feat: x"`, `Reapply "feat: x"` and `fixup! feat: x`, and one of exactly 72 characters, when the rule checks each, then each passes. Proof: `harness/commit-subject.test.js`
- **AC-2:** Given commit subjects `Add the spec`, `feat:no space`, `feat: ` with no summary, `feature: x`, `feat(Harness): x` and one of 73 characters, when the rule checks each, then each fails with a reason that names the broken part, and the reason for `feature` lists the allowed types. Given PR titles `Merge my changes` and `fixup! feat: x`, then both fail. A title of 100 characters passes and one of 101 fails. Proof: `harness/commit-subject.test.js`
- **AC-3:** Given a message file that starts with blank and `#` lines, when the script runs with `--file`, then it judges the first real line: exit 0 for a good one, exit 1 with one `commit-subject:` line on stderr for a bad one. A message with no subject exits 1. No argument, an unknown option or an unreadable file exits 2. Proof: `harness/commit-subject.test.js`
- **AC-4:** Given a temporary git repository that uses this repo's `commit-msg` hook, when `git commit -m "Add x"` runs, then it fails, prints the `commit-subject:` line and makes no commit; `git commit -m "feat: add x"` makes one. Both hooks are executable and load `.githooks/find-node.sh`. Proof: `harness/commit-subject.test.js`
- **AC-5:** Given `AGENTS.md` and `open-pr`, when the test reads them, then the Commits line in Conventions and steps 4 and 10 of the skill each show `<type>(<scope>): <summary>`, and the Commits line names `scripts/commit-subject.mjs`. Proof: `harness/commit-subject.test.js`
- **AC-6:** Given `.github/workflows/pr-title.yml`, when the test parses it, then it runs on the four `pull_request` types above, has `contents: read` as its only permission, a job `pr-title` with a 5 minute timeout that skips Dependabot, and no `run` step that contains `github.event`; the title is passed through `env`. `open-pr` step 11 says to fix a red `pr-title` check by editing the title. Proof: `harness/pr-title-workflow.test.js`
- **AC-7:** After merge, open a draft PR titled `Try a bad title`: the `pr-title` check fails and its log has the `commit-subject:` line. Change the title to `chore: try a good title`: the check runs again and passes. Close the PR. Live procedure.

## Slices

| #   | ACs                          | What ships                                                                        | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the rule, the `commit-msg` hook and the docs (template PR 108). | 260             |
| 2   | AC-6, AC-7                   | The `pr-title` check on the same rule (template PR 109).                          | 110             |

## Open questions

- **Should `master` require the `pr-title` check, as the template's ruleset file does?** Default: A.

  | Option                  | Basis          | Evidence                                                                                                                                                             | Source                                                                                       |
  | ----------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | **A. No (recommended)** | data, judgment | `npm run pr:queue` already refuses a red check. Requiring it needs a human to edit the live ruleset by hand. The template's own live ruleset doesn't require it yet. | `scripts/pr-queue.mjs:78`; `gh api repos/sam-bush-projects/ai-bootstrap/rules/branches/main` |
  | B. Yes                  | judgment       | It would also stop a human from merging a PR with a bad title.                                                                                                       |                                                                                              |

- **How long may a commit subject be?** Default: A.

  | Option                             | Basis          | Evidence                                                                    | Source                                                                                                                             |
  | ---------------------------------- | -------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
  | **A. 72 characters (recommended)** | data, judgment | The template's value. 137 of the 147 commits in the last 57 merged PRs fit. | `gh api repos/sam-bush-projects/Portfolio/pulls/<n>/commits --jq '.[].commit.message'` for each PR                                 |
  | B. 100 characters                  | practice, data | commitlint's default. All 147 commits fit.                                  | https://github.com/conventional-changelog/commitlint/tree/master/%40commitlint/config-conventional and the command above, `gh api` |

- **Use commitlint instead of a script?** Default: A.

  | Option                            | Basis    | Evidence                                                                          | Source |
  | --------------------------------- | -------- | --------------------------------------------------------------------------------- | ------ |
  | **A. No, a script (recommended)** | judgment | The rule is small. A script adds no dependency and runs in CI without an install. |        |
  | B. commitlint                     | judgment | Maintained by others, but it is one more package to update for a one-line rule.   |        |

## Decisions

- 2026-12-26: drafted from the template's `commit-conventions` spec. Differences: `Reapply "` is exempt too, the hook lives in `.githooks/`, Dependabot's titles are skipped, and the title check isn't required.
- 2026-12-26: approved by Sam with every default: the title check is not required, commit subjects have at most 72 characters, and a script instead of commitlint.
- 2026-12-26: the open questions moved to options tables, which specs need since [#310](https://github.com/sam-bush-projects/Portfolio/pull/310). No answer changed.

## Dependencies

- [fast-feedback](fast-feedback.md) (implemented): the pre-commit hook and `.githooks/`.
- [agent-queue](agent-queue.md) (implemented): `npm run pr:queue` refuses a red check.

## Results

Live-procedure results, recorded after merge.

- **AC-7** (2026-12-26, after slice 2 merged as PR 317, run in a cloud session on scratch PR 318): pass.
  - The draft PR titled `Try a bad title` got a red `pr-title` check ([run 52010775004](https://github.com/sam-bush-projects/Portfolio/actions/runs/52010775004)). Its log has the line `commit-subject: missing or malformed type prefix, expected <type>(<scope>): <summary>: "Try a bad title"`.
  - After the title changed to `chore: try a good title`, the check ran again on the same commit and passed ([run 52010830419](https://github.com/sam-bush-projects/Portfolio/actions/runs/52010830419)).
  - PR 318 changed no files and is closed, not merged.
