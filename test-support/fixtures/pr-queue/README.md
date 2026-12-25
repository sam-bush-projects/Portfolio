# pr-queue fixtures

Hand-written inputs for `scripts/pr-queue.mjs` (`docs/specs/agent-queue.md`), written 2026-12-23. Nothing here was fetched from GitHub. The repository is the made-up `o/r`; the shapes follow the GitHub REST responses.

- `gh.js` stands in for `gh`. It logs each call's arguments to `PR_QUEUE_LOG` and answers `gh api` from the JSON file in `PR_QUEUE_FIXTURE`.
- `ready.json` maps each API path (no query) to its list of pages. It is a PR that meets every condition.
- The ready PR changes one file under `docs/`, the last `Images` run succeeded and it has no events.
- `edits.js` holds the changes the test makes to a copy of `ready.json`.
- The stub serves page 1 unless the query (or a `page=` field) names another. An unknown path or page answers HTTP 404. `--paginate` and any command but `gh api` fail.
- An answer `{ "$calls": [a, b] }` gives the nth call to exactly that path the nth answer; the last one repeats. A call to a longer path (`pulls/7/ccr/auto_merge`) does not count as one to `pulls/7`.
- An answer `{ "$fail": { "stderr": "…", "stdout": "", "status": 1 } }` prints both and exits with `status`. With status 0 and a `stdout` that is not JSON, it is a non-JSON answer. `$calls` is resolved first, so one of its answers can be a `$fail`.
