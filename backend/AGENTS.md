# Backend AGENTS

Express 5 API on Node, CommonJS, reading blog posts from PostgreSQL with `pg`. Root rules apply: [../AGENTS.md](../AGENTS.md).

## Commands

Run inside `backend/`, or from the root with `--workspace backend`:

- `npm run lint` runs ESLint with this package's config (`eslint.config.mjs`).
- `npm test` runs `node --test` on `test/**/*.test.js`. These are route tests with a fake database, so they don't need Postgres. The network guard is loaded.
- `npm run test:int` runs `test-int/**/*.int.test.js` against a real Postgres at `TEST_DATABASE_URL` (default 127.0.0.1:55432). Start it from the root with `docker compose -f compose.test.yml up -d`.
- `node app.js` starts the API on port 8080. It needs `.env` and a reachable Postgres.

## Map

```
app.js            entry point: requires db/index.js, calls createApp(db), listens on 0.0.0.0:8080
createApp.js      every route: GET /blog (rate limited), GET /test, POST /test/:id. Takes the db client as a parameter
db/index.js       pg Client from DATABASEHOST, DATABASEUSER, DATABASEPORT, DATABASEPASSWORD, DATABASE (via dotenv)
routes/blog.js    empty: not wired into the app
models/blogPost.js  empty
test/             node:test route tests (createApp with a fake db)
test-int/         integration tests: fresh schema per run, schema.sql + fixture seed
db/schema.sql     blog_posts table (id, title, content)
db/seed.sql       the 11 production posts; loaded after schema.sql by the k8s Postgres
Dockerfile.back   production image (node:26-alpine); built from the repo root: docker build -f backend/Dockerfile.back .
```

## Gotchas

- Never read or print `.env`. It holds the database credentials. Tests must not need it: inject a fake `db` into `createApp`.
- Requiring `db/index.js` opens a real database connection. Only `app.js` may require it.
- The frontend calls `/api/blog`. Vite strips `/api` in development, so backend routes have no `/api` prefix.
- There are no migrations. In production, Postgres runs in the cluster with no persistent storage and loads `db/schema.sql` then `db/seed.sql` on every start. Change posts in `seed.sql`; `test-int/seed.int.test.js` checks it.
- `GET /blog` returns posts newest first (`ORDER BY id DESC`): posts have no date, and new ones are added at the end of `seed.sql`.
- `GET /blog` allows 100 requests a minute per visitor and per pod, counted in memory. A visitor is the `CF-Connecting-IP` address, or the connection's own address when that header is missing or invalid.
- The `/test` routes are sample endpoints, not product features.
- There is no `backend/package-lock.json`. The image runs `npm ci --workspace backend --omit=dev` against the root lockfile, so add or update backend dependencies from the root (`npm install <pkg> --workspace backend`). Only the root `.dockerignore` applies, because the build context is the repo root.

## Specs

- [fast-feedback](../docs/specs/fast-feedback.md): lint and test scripts in the check.
- [project-memory](../docs/specs/project-memory.md): this file.
- [test-pyramid](../docs/specs/test-pyramid.md): integration tests and the network guard.
- [backend-image](../docs/specs/backend-image.md): the image builds from the root lockfile.
- [k8s-deploy](../docs/specs/k8s-deploy.md): the Kubernetes deploy and the seed.
- [blog-editorial-style](../docs/specs/blog-editorial-style.md): newest post first.
- [api-rate-limit](../docs/specs/api-rate-limit.md): the request limit on `GET /blog`.
