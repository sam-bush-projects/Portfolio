# pr-queue fixtures

Hand-written inputs for `scripts/pr-queue.mjs` (`docs/specs/agent-queue.md`), written 2026-12-23. Nothing here was fetched from GitHub. The repository is the made-up `o/r`; the shapes follow the GitHub REST responses.

- `gh.js` stands in for `gh`. It logs each call's arguments to `PR_QUEUE_LOG` and answers `gh api` from the JSON file in `PR_QUEUE_FIXTURE`.
- `ready.json` maps each API path (no query) to its list of pages. It is a PR that meets every condition.
- `edits.js` holds the changes the test makes to a copy of `ready.json`.
- The stub serves page 1 unless the query (or a `page=` field) names another. An unknown path or page answers HTTP 404. `--paginate` and any command but `gh api` fail.
