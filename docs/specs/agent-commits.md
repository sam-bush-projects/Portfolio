---
status: implemented
phase: harness
packages: [root]
---

# agent-commits: tell agent commits from human commits without Claude trailers

## Problem

`scripts/retro-collect.mjs` counts a commit as an agent commit only when its message has a `Co-Authored-By: Claude` trailer or a `Claude-Session:` line. Since 2026-12-13 agent commits carry no trailers (project rule). They are still authored as `noreply@anthropic.com`: 6 of the last 8 commits on `master` (PRs #189 and #190) are. The collector counts them as human, so the monthly retro undercounts agent work and flags `human fix` on PRs no human touched. Ported from the template's `agent-commits` spec (`sam-bush-projects/ai-bootstrap`).

## Scope

In:

- An agent-author rule in `scripts/retro-collect.mjs`: a commit whose author email is in `AGENT_AUTHORS` is an agent commit, with or without a trailer.
- `AGENT_AUTHORS` is one constant in `scripts/retro-collect.mjs`, default `["noreply@anthropic.com"]`.
- The old trailers still count, so history before 2026-12-13 stays right.
- `open-pr` step 3 says how a local session sets that author on its commits.

Out:

- Re-counting past retros (`docs/retros/2026-11.md`, `2026-12.md`) → the next retro reads the new numbers; past files are not edited.
- Any PR-level or branch-name rule → not needed while commits carry the author.
- The rest of the template's `open-pr` changes → a separate spec.

## Behaviour

- **Agent commit:** the commit's `commit.author.email` (REST `pulls/{n}/commits`) matches an entry in `AGENT_AUTHORS`, compared ignoring case, or the message has one of the old trailers. Everything else is a human commit.
- **Human fix:** unchanged. A human commit after an agent commit in the same PR is flagged `human commit after an agent commit`.
- **Local sessions:** cloud sessions already commit as `Claude <noreply@anthropic.com>`. In a local session, `open-pr` step 3 commits with `git commit --author "Claude <noreply@anthropic.com>" -F <file>`. The commit stays signed by the human's key; only the author field changes.
- No trailer and no attribution line is added to any commit or PR body.

## Acceptance criteria

- **AC-1:** Given a fixture commit whose author email is `noreply@anthropic.com` and whose message has no trailer, when the collector runs, then that commit counts in the PR's agent commits. Proof: `harness/retro-collect.test.js`
- **AC-2:** Given a commit with a `Co-Authored-By: Claude` trailer and a human author email, then it still counts as an agent commit. Given an author email of `NoReply@Anthropic.com`, then it counts as an agent commit. Given a human author email and no trailer, then it counts as a human commit. Proof: `harness/retro-collect.test.js`
- **AC-3:** Given a PR with an author-only agent commit followed by a human commit, then it is flagged `human commit after an agent commit`. Given a PR with only author-only agent commits, then it has no such flag. Proof: `harness/retro-collect.test.js`
- **AC-4:** Given `.claude/skills/open-pr/SKILL.md`, when the test reads it, then its commit step shows `--author "Claude <noreply@anthropic.com>"` for local sessions and names no `Co-Authored-By` trailer. Proof: `harness/skills.test.js`
- **AC-5:** After merge, the maintainer runs `npm run retro:collect -- --since 2026-12-13` where `gh` is signed in. PRs #189 and #190 show their agent commits as agent commits and no `human commit after an agent commit` flag. Live procedure.

## Open questions

- Should `AGENT_AUTHORS` be overridable from the environment? Default: no; one constant, changed by PR.

## Decisions

- 2026-12-16: drafted from the template's `agent-commits` spec, as item 1 of the Portfolio sync proposal.
- 2026-12-16: approved by Sam.

## Dependencies

- `learning-loop` (implemented).

## Results

- AC-1: pass. `harness/retro-collect.test.js`, `agent-commits`.
- AC-2: pass. `harness/retro-collect.test.js`, `agent-commits`.
- AC-3: pass. `harness/retro-collect.test.js`, `agent-commits`.
- AC-4: pass. `harness/skills.test.js`.
- AC-5: pass. 2026-12-17, cloud thread with `gh` signed in: `node scripts/retro-collect.mjs --since 2026-12-13 --repo sbush92/Portfolio --json` (the script behind `npm run retro:collect`). PR #188: 1 agent / 0 human commits, #189: 2 / 0, #190: 4 / 0, #191: 1 / 0; none flagged `human commit after an agent commit`.
