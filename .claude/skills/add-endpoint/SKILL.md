---
name: add-endpoint
description: Use when an approved spec adds or changes an Express API route. Adds the handler in createApp.js with unit tests on a fake db, and integration tests when SQL is involved.
---

# Add an API endpoint

## Read first

- The approved spec in `docs/specs/`.
- `backend/AGENTS.md` (Gotchas) and `AGENTS.md` (in context): Dependency rules, Subagents.
- `backend/createApp.js`: every route; the database arrives as `createApp(db)`.
- `backend/test/app.test.js`: unit tests with a fake `db`.
- `backend/test-int/blog.int.test.js` and `backend/db/schema.sql`: integration tests against real Postgres.
- `docs/testing.md`: tiers and the network guard.

## Steps

1. Follow the agent order in `AGENTS.md`: the planner maps each `AC-n` to a test first.
2. Write `AC-n:` unit tests in `backend/test/`. Pass a fake `db` whose `query` returns fixed rows or throws, and cover the error path. Run `npm test --workspace backend` and see them fail.
3. If the route runs SQL, add an `AC-n:` integration test in `backend/test-int/` (file name `*.int.test.js`), seeding from `test-support/fixtures/`. Update `backend/db/schema.sql` if the table changes.
4. Add the handler in `backend/createApp.js`. The path has **no** `/api` prefix (Vite and nginx strip it). Use only the `db` passed to `createApp`. Use parameterised queries (`$1`), never string-built SQL. Return JSON and a 500 on database errors. A route that is public, sends email or signs someone in gets a rate limit, as `GET /blog` has.
5. Call it from the frontend as `/api/<route>`.
6. Run `npm run check`. If SQL changed, run `npm run db:test:up`, `npm run test:int`, then `npm run db:test:down`.
7. Update the routes list in `backend/AGENTS.md`.

## Never

- Require `backend/db/index.js` anywhere except `backend/app.js`.
- Read or print the backend's `.env` file, or connect a test to a real database other than the test one.
- Build SQL from request input by string concatenation.
- Change the production database. `backend/db/schema.sql` is for tests only, and there are no migrations.
- Edit tests to make them pass.

## Stop and report if

- The spec isn't `approved`.
- The route needs a production schema change: that needs a human and its own spec.
- The integration database can't be started (Docker missing): report which criteria stay unproved locally; CI runs `integration`.

## Report

```
Route: <METHOD> /<path> (frontend calls /api/<path>)
Files changed: <list>
AC tests: <AC — tier — test — pass/fail>
Commands run: npm run check → <result>; npm run test:int → <result or "not run: why">
Risks: <production schema or data changes a human must make, with the exact commands, or "none">
```
