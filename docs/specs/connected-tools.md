---
status: implemented
phase: harness
packages: [root]
---

# Connected tools: read-only GitHub and Playwright MCP servers

## Problem

Agents guess about the state of the repo when they could check it:

- whether CI passed;
- what a PR comment said;
- how a page renders.

Today they shell out to `gh` (which can also write) or skip the check. No MCP servers are configured, and nothing keeps them read-only when they are added.

## Scope

In:

- `.mcp.json` with two project MCP servers:
  - `github`: GitHub's remote MCP server, read-only, limited to the repos, issues, pull requests and Actions toolsets;
  - `playwright`: headless, an in-memory profile, loopback origins only;
- `harness/mcp.test.js`, which parses `.mcp.json` and checks each server's read-only settings and that it holds no literal secret;
- the `AGENTS.md` Connected tools section, with token setup for humans;
- recording AC-11 of `hooks` and marking that spec `implemented`.

Out:

- **Database MCP.** The only database agents may use is the throwaway integration database. Each test run creates and drops its own schema there, so a read-only connection would find nothing. Production is off limits. Revisit this if a persistent local development database is added.
- **Error tracking (Sentry or similar).** The apps don't send errors anywhere yet.
- **Writes through MCP.** Writes to GitHub stay with the `gh` CLI, only when a human asks, and the merge guard still applies there.
- **A security boundary.** Playwright's own documentation says its origin allowlist "does not serve as a security boundary". The sandbox and permission rules are Layer 10.

## Behaviour

`.mcp.json`:

```json
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/readonly",
      "headers": {
        "Authorization": "Bearer ${GITHUB_MCP_TOKEN}",
        "X-MCP-Readonly": "true",
        "X-MCP-Toolsets": "repos,issues,pull_requests,actions"
      }
    },
    "playwright": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "@playwright/mcp@0.0.86",
        "--headless",
        "--isolated",
        "--browser=chromium",
        "--allowed-origins=http://localhost:5173;http://127.0.0.1:5173;http://localhost:4173;http://127.0.0.1:4173",
        "--block-service-workers"
      ]
    }
  }
}
```

The `github` server:

- **Read-only twice over:** through the `/readonly` URL and through the `X-MCP-Readonly` header.
- **Four toolsets only:** repos, issues, pull requests and Actions, via `X-MCP-Toolsets`.
- **Token from the environment:** Claude Code expands `${GITHUB_MCP_TOKEN}` from the user's environment when it starts the server. The token is never written to a file.
- **The token** is a fine-grained personal access token for `sbush92/Portfolio` only, with read-only permissions: Contents, Issues, Pull requests, Actions and Metadata.

The `playwright` server:

- **Pinned version:** `@playwright/mcp` is fixed at `0.0.86`, never `@latest`.
- **No saved state:** it runs headless with `--isolated`, so the browser profile lives in memory only and isn't kept between runs.
- **Loopback only:** it may open only the Vite dev server (5173) and the e2e/preview server (4173), on `localhost` or `127.0.0.1`.
- **No service workers:** `--block-service-workers` is set.

**Approval:** Claude Code asks a human to approve each project MCP server the first time it is used. Nothing in this repo sets `enableAllProjectMcpServers`.

**Human setup**, in `AGENTS.md` (Connected tools) and the PR's Risks:

```bash
read -rs GITHUB_MCP_TOKEN && export GITHUB_MCP_TOKEN
```

Run that in the shell that starts Claude Code. It reads the token without echoing it and without saving it to shell history. Never put the token in `~/.bashrc`, a `.env` file or `.mcp.json`. The Playwright server may also need its own browser: `npx -y @playwright/mcp@0.0.86 install-browser chromium` (or the browser path Playwright reports).

## Acceptance criteria

- **AC-1:** Given `.mcp.json`, when the harness test parses it, then it defines exactly the servers `github` and `playwright`. An extra or missing server fails the test and names it. Proof: `harness/mcp.test.js`
- **AC-2:** Given the `github` server, when it is checked, then:
  - its `type` is `http`;
  - its URL is `https://api.githubcopilot.com/mcp/readonly`;
  - `X-MCP-Readonly` is `true`;
  - `X-MCP-Toolsets` lists only names from `repos`, `issues`, `pull_requests` and `actions`;
  - `Authorization` is exactly `Bearer ${GITHUB_MCP_TOKEN}`.

  Dropping the read-only header or adding a toolset fails the test. Proof: `harness/mcp.test.js`

- **AC-3:** Given the `playwright` server, when its args are checked, then:
  - the package is pinned to an exact version (not `@latest`, a range, or no version);
  - `--headless` and `--isolated` are present, and `--user-data-dir` is absent;
  - `--allowed-origins` lists only `http` origins on `localhost` or `127.0.0.1`;
  - `--allow-unrestricted-file-access`, `--cdp-endpoint` and `--extension` are absent.

  Proof: `harness/mcp.test.js`

- **AC-4:** Given `.mcp.json`, when it is scanned, then it holds no literal credential: no `ghp_`, `gho_`, `ghu_`, `ghs_` or `github_pat_` token, no `Bearer` followed by anything except a `${VAR}` reference, and no `password=`. Proof: `harness/mcp.test.js`
- **AC-5:** Given `AGENTS.md`, when the harness test runs, then its Connected tools section:
  - names both servers;
  - gives `read -rs GITHUB_MCP_TOKEN && export GITHUB_MCP_TOKEN`;
  - says writes stay with `gh`;
  - no longer says "Planned".

  Proof: `harness/mcp.test.js`

- **AC-6:** Given a Claude Code session on `master` after merge, with `GITHUB_MCP_TOKEN` exported, when both servers are approved and `/mcp` is opened, then both show as connected. A GitHub tool call that lists this repo's pull requests returns them, and the server offers no write tools (no create, update, merge or comment). A Playwright navigation to `http://localhost:5173` works while `npm start` runs, and a navigation to `https://example.com` is blocked. Live procedure.
- **AC-7:** Given `hooks.md`, when this PR merges, then its AC-11 result is recorded and its status is `implemented`. Proof: `harness/mcp.test.js`

## Open questions

- None open.

## Decisions

- 2026-12-09: Spec approved as drafted, by the repo owner. The database MCP server and error tracking are deferred.
- 2026-12-09: `hooks` AC-11 is recorded from this session's evidence, noting the parts not tried (repo owner).

## Dependencies

- `hooks`: the merge guard still covers `gh` writes; the secrets guard keeps tokens out of reach of file tools.
- `test-pyramid`: the Playwright server uses the same local origins as the e2e tests.

## Results

Recorded 2026-12-09 in a cloud session (Node 26.14.0, Claude Code 2.1.340).

| AC                 | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-5, AC-7 | ✅ `harness/mcp.test.js`: 6 pass; all 6 failed before `.mcp.json`, the `AGENTS.md` section and the hooks record existed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| AC-6               | ✅ 2026-12-12 and 2026-12-13 UTC, Linux VM, Claude Code 2.1.346, a read-only fine-grained `GITHUB_MCP_TOKEN`. In the owner's interactive session, `list_pull_requests` returned PRs #187, #186 and #185, and the `github` server offered 25 tools, none of which create, update, merge or comment (no write was attempted). `claude mcp list` showed `playwright` connected. The navigation checks ran on the pinned Playwright server started from this repo's `.mcp.json` by a small MCP client, not from inside that session: `http://localhost:5173` opened (title `frontend`) while `npm start` ran, and `https://example.com` was blocked with `net::ERR_BLOCKED_BY_CLIENT` |

Mutations, each turning the named test red:

| Mutation                                                        | Red test   |
| --------------------------------------------------------------- | ---------- |
| extra server                                                    | AC-1       |
| `X-MCP-Readonly` removed                                        | AC-2       |
| `X-MCP-Readonly: false`                                         | AC-2       |
| URL without `/readonly`                                         | AC-2       |
| `code_security` toolset added                                   | AC-2       |
| literal `ghp_` token                                            | AC-2, AC-4 |
| `@playwright/mcp@latest`                                        | AC-3       |
| `--headless` removed                                            | AC-3       |
| `--isolated` removed                                            | AC-3       |
| `--user-data-dir` added                                         | AC-3       |
| `https://example.com` origin added                              | AC-3       |
| `--allowed-origins` removed                                     | AC-3       |
| `--allow-unrestricted-file-access` added                        | AC-3       |
| `AGENTS.md` token setup replaced by `export GITHUB_MCP_TOKEN=…` | AC-5       |
| Connected tools says "Planned"                                  | AC-5       |
| hooks AC-11 back to pending                                     | AC-7       |

Found while implementing:

- GitHub's documentation does not say whether the remote MCP server accepts fine-grained tokens. It does: AC-6 passed with one.
