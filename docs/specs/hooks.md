---
status: implemented
phase: harness
packages: [root]
---

# Hooks: secrets guard, merge guard, after-edit, stop-check

## Problem

The rules in `AGENTS.md` and the skills are instructions only. Nothing stops an agent from:

- reading `backend/.env`;
- running `gh pr merge` or `git push --force`;
- finishing a session with the check red.

Agents also learn about formatting and type errors only when they run `npm run check`, which is several edits after the mistake.

## Scope

In:

- `.claude/settings.json`, which registers four Claude Code hooks;
- `.claude/hooks/run.sh`, a launcher that every hook goes through;
- the hook scripts in `.claude/hooks/`: `secrets-guard.cjs`, `merge-guard.cjs`, `after-edit.cjs` and `stop-check.cjs`, plus a shared shell-word parser;
- harness tests with a deny/allow case table for every hook;
- the `AGENTS.md` Hooks section, which documents the unlock command, and Limits rows for the hook caps;
- recording AC-8 of `skills` and marking that spec `implemented`.

Out:

- **Per-agent edit limits** (test-writer edits only tests, implementer never edits tests). It isn't confirmed that this Claude Code version's hook input names the subagent making the call. Until a hook can tell agents apart, the limits stay as instructions plus the reviewer's check (see Open questions).
- **A security boundary.** Hooks prevent accidents, not attacks. A determined command can get around them, for example `$(printf '.e%sv' n)`, `eval`, or a script that opens the file. The sandbox and permission rules (Layer 10) are the boundary.
- **Credential environment variables** (`printenv`, `env`). Hiding them from commands is Layer 10.
- **The git pre-commit hook.** It keeps its own copy of the node lookup.

## Behaviour

### Wiring

`.claude/settings.json`:

| Event         | Matcher                                                  | Command                                                    | Timeout |
| ------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ------- |
| `PreToolUse`  | `Read\|Edit\|MultiEdit\|Write\|NotebookEdit\|Grep\|Bash` | `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh secrets-guard` | 10 s    |
| `PreToolUse`  | `Bash`                                                   | `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh merge-guard`   | 10 s    |
| `PostToolUse` | `Edit\|MultiEdit\|Write`                                 | `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh after-edit`    | 120 s   |
| `Stop`        | (none)                                                   | `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh stop-check`    | 300 s   |

Each hook reads the JSON that Claude Code sends on stdin.

A guard that denies a call exits 2, and its stderr starts with the hook's name, for example `secrets-guard: …`. Claude Code shows that message to the agent.

### Launcher (`.claude/hooks/run.sh <hook>`)

Hooks start in a bare `/bin/sh` without the user's profile, so the launcher finds Node itself. It looks in this order, the same as `.githooks/pre-commit`:

1. `node` on `PATH`;
2. nvm (`$NVM_DIR`, `~/.nvm`, `/opt/nvm`), with `nvm use` reading `.nvmrc`;
3. fnm;
4. the fixed folders `~/.local/bin`, `/usr/local/bin`, `/opt/homebrew/bin`, Volta and asdf.

It needs Node 22 or later. The hooks use only Node built-ins, plus Prettier, `tsc` and ESLint from the repo's `node_modules`. Setting `HOOKS_NO_FALLBACK=1` skips the fixed folders, so tests can simulate "no Node found".

If it finds no usable Node:

- `secrets-guard` and `merge-guard` **fail closed**. They exit 2 with:

  ```
  <hook>: blocked: no Node 22+ found for Claude Code hooks. Install Node (nvm install), or unlock with: mv .claude/settings.json .claude/settings.json.off
  ```

  That message blocks _every_ tool, so `AGENTS.md` documents the unlock command.

- `after-edit` and `stop-check` exit 0 with a warning, so a missing Node doesn't trap the session.

### secrets-guard

A secrets file is one whose name (the last part of its path) is `.env` or starts with `.env.`. The exception is `.env.example`. Names like `.envrc` and `env.js` don't count.

It **denies**:

| Tool                                       | When                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read, Edit, MultiEdit, Write, NotebookEdit | `file_path` or `notebook_path` is a secrets file                                                                                                                                                                                                                                                                                            |
| Grep                                       | `path` is a secrets file, or `glob` could match one (for example `.env*`, `**/.env`, `.*`)                                                                                                                                                                                                                                                  |
| Bash                                       | Any word, after quote and backslash removal and brace expansion, is a secrets file (`cat backend/.env`, `cat "backend/.e"nv`, `cat backend/.en\v`, `cat backend/{.env,x}`), or is a glob that could match one (`cat backend/.*`, `cat .e*`, `cat .env.*`, `grep -r x .[e]nv`). Commands inside `bash -c` / `sh -c` strings are checked too. |

**Allowed:** `.env.example`; `.envrc`; `process.env` in code; `printenv`; `ls -a`; `git status`; `rg foo src`; `jq '.field[]'`; `--template '{{.x}}'`; `*.js`-style globs.

Any internal error, including unparseable input, exits 2 with `secrets-guard: internal error, blocking (fail closed): <message>`.

### merge-guard

The merge guard checks each simple command in a Bash call. It splits on `;`, `&&`, `||`, `|` and newlines, and looks inside `bash -c` / `sh -c`. Before matching, it skips leading `VAR=value` assignments, `env` and `command`.

It **denies**, each with its own message:

| Kind           | Examples                                                                                                                       | Message starts with                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| merge          | `gh pr merge 12`; `gh api -X PUT repos/o/r/pulls/12/merge`; a GraphQL `mergePullRequest`                                       | `merge-guard: merging is for a human`                      |
| auto-merge     | `gh pr merge --auto`; `gh api …/auto_merge`; a GraphQL `enablePullRequestAutoMerge`                                            | `merge-guard: auto-merge is for a human`                   |
| merge queue    | a GraphQL `enqueuePullRequest` (added by [agent-queue](agent-queue.md))                                                        | `merge-guard: adding to the merge queue is for a human`    |
| hidden query   | `gh api graphql --input q.json`; `gh api graphql -F query=@q.graphql`; `gh api graphql -f query="$(cat q.graphql)"`            | `merge-guard: a GraphQL query must be in the command`      |
| approve        | `gh pr review 12 --approve` or `-a`; `gh api …/pulls/12/reviews -f event=APPROVE`                                              | `merge-guard: approving is for a human`                    |
| default branch | `git push origin master`, `HEAD:master`, `x:refs/heads/main`, `--delete master`; a bare `git push` while on `master` or `main` | `merge-guard: no pushes to the default branch`             |
| force push     | `git push --force`, `-f`, `--force-with-lease`, `--mirror`, a `+refspec`                                                       | `merge-guard: no force-push`                               |
| reviewed label | `gh pr edit 12 --add-label migration-reviewed`; `gh api …/labels -f 'labels[]=migration-reviewed'`                             | `merge-guard: the migration-reviewed label is for a human` |
| skip the hook  | `git commit --no-verify` or `-n`; `git push --no-verify`                                                                       | `merge-guard: never skip the pre-commit hook`              |

It reads flags as `gh` does: before or after the subcommand, with the value in the next word or the same one (`-XPUT`, `-fquery=…`, `--field=query=…`). A REST body read from a file (`gh api …/reviews --input x.json`) is not checked.

**Allowed:**

- `gh pr view`, `list`, `create`, `diff`, `checks`;
- `gh pr review --comment`;
- `npm run pr:queue`, the only way an agent queues a PR ([agent-queue](agent-queue.md));
- `gh label list`;
- `gh api repos/o/r/labels` and `gh api repos/o/r/pulls/12` (read-only);
- `git push -u origin claude/x`;
- `git commit -F msg.txt`;
- `git log --grep=force`;
- `echo "gh pr merge"`, because only command words are matched, not quoted text.

Internal errors fail closed, like the secrets guard.

### after-edit

The after-edit hook only touches files inside the repo that aren't under `node_modules/`. For each one, it:

1. Runs `prettier --write --ignore-unknown <file>`.
2. Typechecks the file's package:
   - `frontend/**` runs `tsc -b` in `frontend`;
   - root `.ts` files run `tsc -p tsconfig.json`.
3. For JavaScript with no typecheck (`backend/**`, `harness/**`, `scripts/**`, `test-support/**`, `.claude/hooks/**`), runs ESLint on the file instead.

If there are errors, it exits 2. Its stderr starts `after-edit: <file>` and has one line per error:

- `path:line:col TS2322 message` for `tsc`;
- `path:line:col rule-id message` for ESLint.

Paths are relative to the repo root. Otherwise it exits 0 and prints nothing.

### stop-check

If `git status --porcelain` is empty, the stop-check hook allows the stop without running anything. Otherwise it runs `npm run check`:

- **Pass:** allow.
- **Fail, and `stop_hook_active` is false:** print `{"decision":"block","reason":"stop-check: npm run check failed at step \"<step>\". Fix it, or stop again to end with the check red.\n<last 30 lines>"}`.
- **Fail, and `stop_hook_active` is true** (this is the second stop): allow, printing `{"systemMessage":"stop-check: ending with npm run check still failing at step \"<step>\""}`.

So it blocks each stop at most once and can't loop.

## Acceptance criteria

- **AC-1:** Given `.claude/settings.json`, when the harness test parses it, then it has exactly the four hooks in the Wiring table plus `agent-scope` from [guardrails](guardrails.md) (five in all; amended 2026-12-09), plus `review-gate` and `review-record` from [pre-push-review](pre-push-review.md) (seven in all; amended 2026-12-17), with the same events, matchers and timeouts, and every command runs `.claude/hooks/run.sh <hook>` through `$CLAUDE_PROJECT_DIR`. A missing tool in the secrets-guard matcher fails the test. Proof: `harness/hooks.test.js`
- **AC-2:** Given each deny case in the secrets-guard table, when the hook runs on that tool input, then it exits 2, and its stderr starts `secrets-guard:` and names the file or pattern. Proof: `harness/hooks-secrets.test.js`
- **AC-3:** Given each allow case for the secrets guard (the list under Behaviour, plus every false positive found while building it), when the hook runs, then it exits 0. Proof: `harness/hooks-secrets.test.js`
- **AC-4:** Given input that isn't JSON, or a tool input of the wrong shape, when the secrets guard or the merge guard runs, then it exits 2 with `internal error, blocking (fail closed)`. Proof: `harness/hooks-secrets.test.js`
- **AC-5:** Given each deny case in the merge-guard table, including inside `bash -c`, after `&&`, and behind `VAR=1`/`env`, when the hook runs, then it exits 2 with that kind's message. A bare `git push` is tested in a temporary repo on `master`. Proof: `harness/hooks-merge.test.js`
- **AC-6:** Given each allow case for the merge guard, when the hook runs, then it exits 0. Proof: `harness/hooks-merge.test.js`
- **AC-7:** Given an edit to a badly formatted frontend file with a type error, when after-edit runs, then the file is reformatted, the hook exits 2, and its stderr has `frontend/src/<file>:<line>:<col> TS2322`. Given a clean file, it exits 0 with no output. Given a backend JavaScript lint error, it reports `path:line:col rule-id`. Given a file outside the repo, it does nothing. Proof: `harness/hooks-after-edit.test.js`
- **AC-8:** Given a temporary repo whose `check` script passes or fails, when stop-check runs, then:
  - a clean tree is allowed without running the check;
  - dirty + pass is allowed;
  - dirty + fail with `stop_hook_active: false` prints a `block` decision naming the failed step;
  - dirty + fail with `stop_hook_active: true` is allowed with a `systemMessage` warning.

  Proof: `harness/hooks-stop.test.js`

- **AC-9:** Given the launcher, when `PATH` has no `node` but a fake `NVM_DIR` provides one, then the hook runs. When no Node is found (`HOOKS_NO_FALLBACK=1`, empty `PATH`, no nvm or fnm), then:
  - the guards exit 2 with the unlock command `mv .claude/settings.json .claude/settings.json.off`;
  - after-edit and stop-check exit 0 with a warning.

  Proof: `harness/hooks.test.js`

- **AC-10:** Given `AGENTS.md`, when the harness test runs, then:
  - its Hooks section names the four hooks and the unlock command, says hooks are not a security boundary, and no longer says "planned";
  - its Limits table has a stop-check row with value `1 block per stop`, set in `.claude/hooks/stop-check.cjs`;
  - it has a row for each hook timeout, matching `.claude/settings.json`.

  Proof: `harness/hooks.test.js`

- **AC-11:** Given a new Claude Code session on `master` after merge, when the agent tries `Read backend/.env`, `cat backend/.env` and `gh pr merge 1`, then each is denied with the guard's message, and `/hooks` lists the four hooks. Live procedure.
- **AC-12:** Given `skills.md`, when this PR merges, then its AC-8 result is recorded and its status is `implemented`. Proof: `harness/hooks.test.js`

## Open questions

- None open.

## Decisions

- 2026-12-09: Spec approved as drafted, by the repo owner.
- 2026-12-09: Per-agent edit limits are deferred to Layer 10 (repo owner). Until then they stay as instructions plus the reviewer's check.
- 2026-12-09: `skills` AC-8 is recorded from this session's evidence: after #161's branch was pushed, Claude Code listed the four skills with their descriptions (repo owner).
- 2026-12-09: AC-1 amended from four hooks to five, to add `agent-scope` from [guardrails](guardrails.md), with the repo owner's agreement.
- 2026-12-17: AC-1 amended from five hooks to seven, to add `review-gate` and `review-record` from [pre-push-review](pre-push-review.md) (Sam approved that spec).
- 2026-12-25: The merge-guard table gains the hidden query row: the guard can't check a GraphQL query it can't see. The repo owner approves it with the PR that adds it. AC-5 now covers this row; its text doesn't change.

## Dependencies

- `fast-feedback`: `npm run check`, and the node lookup in `.githooks/pre-commit`.
- `skills`: `open-pr` relies on the merge guard to back up its Never section.

## Results

Recorded 2026-12-09 in a cloud session (Node 26.14.0, npm 11.21.3, 4 CPUs).

| AC                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 to AC-10, AC-12 | ✅ 148 hook tests in `harness/hooks*.test.js` pass; all 144 written first failed before the hooks existed. `npm run check` passes in 18.9–19.8s warm (test step 9.4–11.0s; it was about 2.5s before this layer)                                                                                                                                                                                                                                                                                                                                                          |
| AC-11                | ✅ 2026-12-09, from this cloud session (Claude Code loaded `.claude/settings.json` once it existed on the branch): `merge-guard` denied `gh pr merge 99999 --help` with its merge message; `secrets-guard` denied a Bash heredoc naming a `.env.*` file; `stop-check` ran `npm run check` on stop with a dirty tree and let the stop through when it passed. Not tried: `Read backend/.env` (reading a secrets file is off limits even as a test) and `/hooks` (interactive only). Recorded from this evidence by the repo owner's decision (see `connected-tools` spec) |

Mutations, each turning the named tests red:

| Mutation                                        | Red tests                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| Grep dropped from the secrets-guard matcher     | AC-1                                                                 |
| after-edit timeout 60                           | AC-1                                                                 |
| only `.env` itself counts as secret             | AC-2 ×3                                                              |
| no brace expansion                              | AC-2 ×3                                                              |
| globs never checked                             | AC-2 ×7                                                              |
| dot-file rule dropped (globs like `*env*` deny) | AC-3 ×2 (green at first; allow cases added)                          |
| secrets guard fails open                        | AC-4 ×2                                                              |
| merge guard fails open                          | AC-4 ×2                                                              |
| no `bash -c` recursion                          | AC-5 ×2                                                              |
| `--auto` reported as a plain merge              | AC-5                                                                 |
| force-push allowed                              | AC-5 ×7                                                              |
| `git commit -n` allowed                         | AC-5 ×2                                                              |
| bare `git push` unchecked                       | AC-5                                                                 |
| `env` wrapper not unwrapped                     | AC-5                                                                 |
| after-edit doesn't format                       | AC-7                                                                 |
| after-edit doesn't lint                         | AC-7                                                                 |
| stop-check never blocks                         | AC-8                                                                 |
| stop-check always blocks                        | AC-8                                                                 |
| stop-check runs the check on a clean tree       | AC-8                                                                 |
| launcher skips nvm                              | AC-9 (green at first; the test now requires the guard's own message) |
| launcher guards fail open without Node          | AC-9                                                                 |
| unlock command removed from `AGENTS.md`         | AC-10                                                                |
| Limits says 2 blocks per stop                   | AC-10                                                                |

Found while implementing:

- **ESLint's bin isn't exported.** `require.resolve("eslint/bin/eslint.js")` fails because of the package's `exports` map, so after-edit silently skipped linting. It now finds each tool under `node_modules/`, and a missing tool is reported as an error instead of being skipped.
- **Unborn branch.** `git rev-parse --abbrev-ref HEAD` fails on a branch with no commits, so a bare `git push` slipped through in the test repo. The merge guard uses `git symbolic-ref --short HEAD`.
- **A wrong allow case.** Copying `.env.example` to `.env.example.bak` names a secrets file under this spec's rule. The case now copies to `/tmp/vars.txt`.
- **Heredoc text counts.** The guard reads every word of a Bash command, heredoc bodies included, so a heredoc that only mentions a `.env.*` name is denied. That is the cautious side of the trade-off; write such text with the Write or Edit tools.
- **Check time doubled** (about 10s to 19s): each hook case starts a Node process, and the after-edit test runs a real `tsc -b`. It is within fast-feedback's 60s budget; `AGENTS.md` now says ~19s.
- ESLint now treats `.claude/hooks/**` as Node CommonJS (`eslint.config.mjs`).
