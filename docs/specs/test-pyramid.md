---
status: implemented
phase: harness
packages: [root, frontend, backend]
---

# Test pyramid: unit, fixture, integration and end-to-end tiers

## Problem

Agents should prove each change at the lowest tier that can prove it, and tests must never touch live sites or services. Today:

- the frontend has no unit tests;
- `e2e-spec.js` tests an inline copy of old menu code, not the app;
- nothing runs the backend against a real Postgres;
- one Playwright test (`test-1.spec.ts`) and a Selenium script drive the **live** samuelbush.me;
- Cypress is configured but never runs;
- the Playwright CI workflow is disabled on GitHub. Its last run failed at `npm ci`, which PR 0 (#156) fixed;
- no guard stops a unit test from calling the internet.

## Scope

In:

- frontend unit tests with Vitest, jsdom and React Testing Library, run by `npm run check`;
- a network guard for every unit-test runner;
- a shared `cleanEnv()` helper for tests that spawn git or repo scripts;
- a blog-post fixture with an integrity test;
- backend integration tests against a local Postgres (`npm run test:int`), using `compose.test.yml` locally and a service container in CI;
- end-to-end Playwright tests against local Vite only, with outside requests blocked (`npm run test:e2e`);
- the `integration` and `e2e` CI workflows;
- removing the legacy tests and their dependencies: Cypress, Selenium, `test-1.spec.ts`, `e2e-spec.js`, and the unused `chance` and `selenium` packages;
- `docs/testing.md`;
- harness tests that keep the tiers from drifting.

Out:

- making `integration` and `e2e` required checks: Layer 9 (ruleset);
- the Playwright MCP server: Layer 8;
- fixing `Dockerfile.front` and the unused Ionic and Cordova dependencies: their own PRs.

## Behaviour

| Tier        | Files                                                                                                          | Command                      | Runs in                                              |
| ----------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------- |
| unit        | `frontend/src/**/*.test.tsx?` (Vitest); `backend/test/**/*.test.js`, `harness/`, `test-support/` (`node:test`) | `npm run check` (`npm test`) | pre-commit, CI `check`                               |
| fixture     | `test-support/fixtures/*.json` plus its integrity test                                                         | `npm run check`              | pre-commit, CI `check`                               |
| integration | `backend/test-int/**/*.int.test.js`                                                                            | `npm run test:int`           | CI `integration`; locally after `npm run db:test:up` |
| end-to-end  | `playwright/tests/*.spec.ts`                                                                                   | `npm run test:e2e`           | CI `e2e`; locally                                    |

**Rule:** pick the lowest tier that proves the criterion. Use e2e only for what needs a real browser and router.

**Network guard** (`test-support/network-guard.cjs`):

- It patches `net.Socket.prototype.connect`, so it covers `http`, `https`, `fetch` and `pg`.
- A connection to any host other than `localhost`, `127.0.0.1` or `::1` throws `network-guard: blocked connection to <host>:<port>`.
- It is loaded with `node --require` for every `node:test` run, and as a Vitest `setupFiles` entry.

**`cleanEnv()`** (`test-support/clean-env.cjs`) returns a copy of `process.env` without:

- any `GIT_*` variable;
- `GITHUB_EVENT_NAME`, `GITHUB_EVENT_PATH`, `GITHUB_OUTPUT`, `GITHUB_ENV` and `GITHUB_STATE`.

Every test that spawns git or a repo script must pass `env: cleanEnv()`.

**Fixture:** `test-support/fixtures/blog-posts.json` holds 13 posts `{ id, title, content }`. 13 posts gives 3 pages at 6 per page. Vitest, Playwright and the integration seed all use it.

**Integration:**

- `backend/db/schema.sql` creates `blog_posts`.
- The tests connect to `TEST_DATABASE_URL`, default `postgres://portfolio:portfolio_test@127.0.0.1:15432/portfolio_test`. That is a local throwaway password, not a secret.
- Each run creates a fresh Postgres schema, applies `schema.sql`, seeds the fixture, calls `createApp(realClient)`, then drops the schema.
- `compose.test.yml` runs `postgres:16-alpine` on host port 15432. `npm run db:test:up` and `npm run db:test:down` start and stop it.
- The tests never read `backend/.env`.

**End-to-end:**

- `playwright.config.ts` keeps `baseURL` on `127.0.0.1:4173` and starts Vite through `webServer`.
- A shared fixture (`playwright/fixtures.ts`) aborts every request to a non-loopback origin and fails the test, naming the URL.
- `/api/blog` is answered from the blog-post fixture with `page.route`, so no backend or database is needed.

**CI:**

- **`integration.yml`:**
  - `postgres:16-alpine` service on port 15432, with a health check;
  - `npm ci`, then `npm run test:int`;
  - timeout 10 minutes.
- **`e2e.yml`** (replaces `playwright.yml`; see Open questions):
  - `npm ci`, then `npx playwright install --with-deps chromium`, then `npm run test:e2e`;
  - uploads the report on failure;
  - timeout 15 minutes.
- **Both** run on `pull_request` and `push` for `master`, take Node from `.nvmrc`, and have `contents: read`.

**Scripts:**

- root: `test:int` and `test:e2e`, plus `db:test:up` and `db:test:down`;
- frontend: `test` (`vitest run`);
- backend: `test:int`.
- `test:pw`, `playwright`, `ci` and `e2e` (the Cypress opener) are removed.

## Acceptance criteria

- **AC-1:** Given the blog API returns the 13 fixture posts, when `Blog` renders at `/blog`, then 6 post titles (`Post 1`–`Post 6`) and page buttons `1`, `2`, `3` are shown, and `1` has `aria-current="page"`. Proof: `frontend/src/components/Blog.test.tsx`
- **AC-2:** Given the same posts, when `Blog` renders at `/blog?page=3`, `/blog?page=99` and `/blog?page=abc`, then it shows `Post 13` only, `Post 13` only (clamped to the last page), and `Post 1`–`Post 6` (invalid input falls back to page 1). Proof: `frontend/src/components/Blog.test.tsx`
- **AC-3:** Given the blog API request rejects with `boom`, when `Blog` renders, then the text `Error loading blog posts: boom` is shown and no page buttons are. Proof: `frontend/src/components/Blog.test.tsx`
- **AC-4:** Given each path in `AppRoutes` (`/`, `/about`, `/work`, `/blog`, `/contact`, `/code-of-conduct`), when it renders inside a `MemoryRouter`, then it doesn't throw and renders a non-empty page. Proof: `frontend/src/AppRoutes.test.tsx`
- **AC-5:** Given a unit-test process with the network guard loaded, when code connects to `example.com:443`, then it fails with `network-guard: blocked connection to example.com:443`. Connections to `127.0.0.1` still work. This holds for the `node:test` runner. Proof: `test-support/network-guard.test.js`
- **AC-6:** Given the Vitest setup, when a test connects to a non-loopback host, then it fails with the same `network-guard: blocked` message. Proof: `frontend/src/test/networkGuard.test.ts`
- **AC-7:** Given an environment containing `GIT_DIR`, `GIT_INDEX_FILE`, `GIT_WORK_TREE`, `GITHUB_EVENT_NAME`, `GITHUB_EVENT_PATH` and `GITHUB_OUTPUT`, when `cleanEnv()` is called, then none of them are present, and `PATH` and `HOME` are kept unchanged. Proof: `test-support/clean-env.test.js`
- **AC-8:** Given `test-support/fixtures/blog-posts.json`, when the check runs, then:
  - it holds exactly 13 posts;
  - the ids are unique;
  - every `title` and `content` is a non-empty string.

  A fixture that breaks any of these fails `npm run check`. Proof: `test-support/fixtures.test.js`

- **AC-9:** Given a local Postgres at `TEST_DATABASE_URL` with `schema.sql` applied and the fixture seeded, when `GET /blog` is called on `createApp(realClient)`, then the response is 200 with the 13 fixture posts' titles. Proof: `backend/test-int/blog.int.test.js`
- **AC-10:** Given the same database without the `blog_posts` table, when `GET /blog` is called, then the response is 500 with a JSON `error` naming `blog_posts`. Proof: `backend/test-int/blog.int.test.js`
- **AC-11:** Given `npm run check`, when it runs, then no integration or e2e test runs: no file under `backend/test-int/` or `playwright/` is matched by any `test` script. Proof: `harness/test-tiers.test.js`
- **AC-12:** Given the Playwright tests with `/api/blog` answered from the fixture, when `/blog` is opened, then 6 posts show, clicking page `3` shows `Post 13`, and the URL has `?page=3`. Proof: `playwright/tests/blog.spec.ts`
- **AC-13:** Given any Playwright test, when the page requests a non-loopback origin, then the request is aborted and the test fails naming that URL. Also, no file under `playwright/` contains an `http(s)://` URL to a non-loopback host other than `localhost`. Proof: `harness/test-tiers.test.js`
- **AC-14:** Given `integration.yml` and `e2e.yml`, when the harness test parses them, then each:
  - runs on `pull_request` and `push` for `master`;
  - uses `npm ci` and `node-version-file: .nvmrc`;
  - has `contents: read` and a `timeout-minutes` of 10 (integration) or 15 (e2e);
  - and `integration.yml` has a `postgres:16-alpine` service on port 15432, below 32768, the start of Linux's outgoing port range; `compose.test.yml` uses the same port.

  Proof: `harness/test-tiers.test.js`

- **AC-15:** Given the repo, when the harness test runs, then `cypress/`, `cypress.config.ts`, `selenium/`, `e2e-spec.js` and `playwright/tests/test-1.spec.ts` don't exist, and `cypress`, `selenium` and `chance` aren't in any `package.json`. Proof: `harness/test-tiers.test.js`
- **AC-16:** Given `docs/testing.md`, when the harness test reads it, then it has a row for each of the four tiers (unit, fixture, integration, end-to-end), naming a command that exists in the root `package.json`, and it states the "lowest tier" rule. Proof: `harness/test-tiers.test.js`
- **AC-17:**
  - Given a local Postgres 16 on port 15432, when `npm run test:int` runs, then AC-9 and AC-10 pass.
  - Given a clean tree, when `npm run check` runs, then it passes in under 60s warm.

  Live procedure; results recorded in this spec.

- **AC-18:** Given this PR, when its CI runs, then the `check`, `integration` and `e2e` jobs are all green. Live procedure, recorded after merge.

## Open questions

- None open.

## Decisions

- 2026-12-09: Vitest with React Testing Library for frontend unit tests (Q3).
- 2026-12-09: Delete Cypress, Selenium and `test-1.spec.ts`, and replace `e2e-spec.js` (Q5).

- 2026-12-09: Spec approved.
- 2026-12-09: `blog_posts` uses the default 3-column schema (`id serial primary key, title text not null, content text not null`). To check against production: the repo has no record of the real table.
- 2026-12-09: `playwright.yml` is replaced by a new `e2e.yml`, which starts enabled, so no GitHub setting changes.
- 2026-12-27: The test database moves from host port 55432 to 15432 (AC-14, AC-17). Linux gives ports 32768 to 60999 to outgoing connections, so one can hold 55432 when Docker starts the database. The port was taken twice (Integration runs 51984520109 and 52076764833: `failed to bind host port 0.0.0.0:55432/tcp: address already in use`). The 2026-12-09 results keep the old port. On 15432, `npm run test:int` passes against a local PostgreSQL 16.

## Dependencies

- `fast-feedback`, `project-memory`, `specs-first` (all implemented).

## Results

Recorded 2026-12-09 in a cloud session (Node 26.14.0, npm 11.21.3). Docker isn't available there, so a throwaway PostgreSQL 16 ran locally on 127.0.0.1:55432 with the same user, password and database as `compose.test.yml`.

| AC                    | Result                                                                                                                                                                                                                                                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-4          | ✅ Vitest: 12 tests pass (`Blog.test.tsx`, `AppRoutes.test.tsx`, `test/networkGuard.test.ts`)                                                                                                                                                                                                                    |
| AC-5, AC-7, AC-8      | ✅ `node:test` in `test-support/`                                                                                                                                                                                                                                                                                |
| AC-6                  | ✅ Vitest guard test passes; without `setupFiles` it fails                                                                                                                                                                                                                                                       |
| AC-9, AC-10           | ✅ `npm run test:int`: 2 pass in 0.6s; no `it_*` schemas left afterwards. Unreachable database: both tests cancelled, exit 1, message `cannot reach the test database at 127.0.0.1:55499 … Run npm run db:test:up`, password not printed                                                                         |
| AC-11, AC-13 to AC-16 | ✅ `harness/test-tiers.test.js`                                                                                                                                                                                                                                                                                  |
| AC-12                 | ✅ `npm run test:e2e`: 2 pass in 2.8s (local Chromium via `PW_CHROMIUM_PATH`). A probe test that fetched `https://example.com/x` failed with `e2e tests may only reach loopback; blocked: https://example.com/x`                                                                                                 |
| AC-17                 | ✅ `test:int` passes (above). `npm run check` passes in 9.8–10.1s warm (format 1.4s, lint 2.6s, typecheck 3.6–3.8s, test 2.2–2.3s)                                                                                                                                                                               |
| AC-18                 | ✅ PR head `03a3b2d`: `check`, `integration` and `e2e` green. After merge, `master` at `eceaf07`: `check` (05:10:42Z), `integration` (05:10:43Z) and `e2e` (05:10:59Z) green. CodeQL `Analyze (python)` failed on both: no Python code is left, and the CodeQL default setup still lists Python (a repo setting) |

Mutations, each turning exactly the named test red:

| Mutation                              | Red test |
| ------------------------------------- | -------- |
| guard always allows                   | AC-5     |
| Vitest without the guard setup file   | AC-6     |
| clamp before load restored            | AC-2 ×2  |
| error text changed                    | AC-3     |
| backend unit glob widened to `test*/` | AC-11    |
| live URL in `blog.spec.ts`            | AC-13    |
| fixture stops aborting                | AC-13    |
| integration port 5432                 | AC-14    |
| e2e timeout 60                        | AC-14    |
| "lowest tier" rule removed            | AC-16    |
| `chance` re-added                     | AC-15    |
| `e2e-spec.js` recreated               | AC-15    |
| duplicate fixture id                  | AC-8     |

Found while implementing:

- **App bug, fixed in `Blog.tsx`.** Before the posts loaded, `totalPages` was 1, so the clamping effect rewrote `?page=3` to page 1. Every deep link to a later blog page opened page 1. Clamping now waits for loading to finish (AC-2).
- **AC-13 and `home.spec.ts`.** The literal-URL check also matched `home.spec.ts`'s expected LinkedIn and GitHub `href` values. These are assertions, not requests. They are now anchored regexes, which are just as exact, so `playwright/` holds no live URLs.
- **Playwright fixture.** The root package is CommonJS, so Playwright compiles `fixtures.ts` to CommonJS: it uses `__dirname`, not `import.meta`.
