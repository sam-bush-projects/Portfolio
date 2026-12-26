# setup-check fixtures

Hand-written for `scripts/setup-check.mjs` (`docs/specs/setup-check.md`), 2026-12-23. `harness/template-sync.test.js` uses `gh.js` too. Nothing here was fetched from GitHub. The repository is the made-up `o/r`; the shapes follow the GitHub REST responses.

- `gh.js` stands in for `gh`. It logs each call's arguments to `SETUP_CHECK_LOG` and answers `gh api` from the JSON file in `SETUP_CHECK_FIXTURE`.
- That file maps each API path (no query) to its answer. A list, also one inside an object with `total_count`, is cut into pages by `per_page` and `page`. `{ "http": 403 }` answers with that HTTP error. An unknown path answers HTTP 404. A call that is not a GET (`-X`, or a field flag or `--input`) is answered only from the key `"POST <path>"`, or its own method.
- `--paginate`, `--slurp`, `--jq`, `--template`, `--include` and any command but `gh api` fail.
- `edits.js` builds the matching repository from the real `.github/rulesets/master.json`, with made-up CodeQL, workflow and `production` secret answers, and holds the changes the test makes to it.
