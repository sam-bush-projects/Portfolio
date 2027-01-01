# Testing

**Pick the lowest tier that proves the criterion.** A unit test that proves it beats an integration test, and an integration test beats an end-to-end test. Use end-to-end only for what needs a real browser, router and page.

Spec: [test-pyramid](specs/test-pyramid.md).

## Tiers

| Tier        | Files                                                                                                                                                                      | Command            | Runs in                                              |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------- |
| unit        | `frontend/src/**/*.test.{ts,tsx}` (Vitest + jsdom + React Testing Library); `backend/test/**/*.test.js`, `harness/**/*.test.js`, `test-support/**/*.test.js` (`node:test`) | `npm run check`    | pre-commit hook, CI `check`                          |
| fixture     | `test-support/fixtures/*.json`, checked by `test-support/fixtures.test.js`                                                                                                 | `npm run check`    | pre-commit hook, CI `check`                          |
| integration | `backend/test-int/**/*.int.test.js` (real Postgres 16)                                                                                                                     | `npm run test:int` | CI `integration`; locally after `npm run db:test:up` |
| end-to-end  | `playwright/tests/*.spec.ts` (Chromium against local Vite)                                                                                                                 | `npm run test:e2e` | CI `e2e`; locally                                    |

## Rules

- **No live services.** Unit tests load the network guard (`test-support/network-guard.cjs`): a connection to any host other than loopback throws `network-guard: blocked connection to <host>:<port>`. E2E tests import `test` and `expect` from `playwright/fixtures.ts`, which aborts every non-loopback request and fails the test. No test reads `backend/.env`.
- **Name tests after criteria:** `describe("<spec-slug>")` with `it("AC-n: …")`.
- **Test what a guard lets through.** Code that refuses or filters (a hook, the network guard, an input check) needs a test for what it must let through, as well as for what it must refuse. A guard that refuses everything passes every refusal test. Use an ordinary, real-world value in the "lets through" test.
- **Mock at the edge.** Frontend unit tests stub `fetch`. E2E tests answer `/api/blog` from the fixture. Backend unit tests pass a fake `db` to `createApp(db)`. Integration tests pass a real `pg` client.
- **Shared fixtures** live in `test-support/fixtures/`. `blog-posts.json` (13 posts, so 3 pages at 6 per page) is used by Vitest, Playwright and the integration seed. Its integrity test runs in the check.
- **Spawning git or repo scripts?** Pass `env: cleanEnv()` (`test-support/clean-env.cjs`). Git exports `GIT_DIR` and `GIT_INDEX_FILE` to hooks, and CI sets `GITHUB_*` event variables. Inherited, they make a test's temporary repo act on the real one.
- **A test that needs git makes its own temporary repository** (`git init`, with `env: cleanEnv()`). It never reads the checkout's history: the `check` job in CI fetches only one commit, so such a test passes here and fails there.
- **Decide how far a check goes before you write it.** For one that prevents accidents and is not a security boundary, cover the forms the repo, an agent or a real PR produces. Refuse input it can't read for certain, or list it as a known gap; don't add a rule for each rare form. If it must read a real format such as Markdown, compare it with a real parser on random input before it merges, or use that parser. The PR verdict parser took six fix PRs in the template and 26 port PRs in two days, for forms that reviewers found.
- **Match a URL by its start or its hostname,** never with `url.includes("<host>")`: CodeQL fails the PR on that, in tests too.

## Integration tests locally

1. Start Postgres 16 on 127.0.0.1:15432 with `npm run db:test:up` (Docker; throwaway test credentials).
2. Run `npm run test:int`. Each run creates its own schema, applies `backend/db/schema.sql`, seeds the fixture and drops the schema at the end.
3. Stop the database with `npm run db:test:down`.

To use another database, set `TEST_DATABASE_URL`. If it can't be reached, the tests fail with `cannot reach the test database at <host>:<port>` and never print the password.

## End-to-end tests locally

Run `npm run test:e2e`. Playwright starts Vite on 127.0.0.1:4173 itself. Run `npx playwright install chromium` once first. If a machine has a preinstalled Chromium that doesn't match the pinned Playwright version, point `PW_CHROMIUM_PATH` at it.

If the browser install fails or times out in CI, first check that the pinned Playwright supports the runner's OS (`ubuntu-latest` moves to new Ubuntu releases), and bump `@playwright/test` before raising timeouts or adding caches.
