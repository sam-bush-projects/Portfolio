---
status: implemented
phase: feature
packages: [root, frontend]
---

# Frontend image serves the Vite build

## Problem

`Dockerfile.front` copies the `frontend/` source folder into nginx. The production image (`ghcr.io/sbush92/portfolio`) therefore serves `index.html` pointing at `/src/main.tsx`, which browsers can't run, and also ships `package.json`, configs and tests. Nothing runs `vite build`. Two smaller gaps show up once the build is served: nginx has no SPA fallback, so a direct load of `/blog` or `/about` returns 404, and nginx doesn't proxy `/api/*`, so the Blog page's `fetch("/api/blog")` fails in production. This affects every visitor to samuelbush.me. Tracked in issue #174 (item 1).

## Scope

In:

- `Dockerfile.front` as a two-stage build: Node builds `frontend/dist`, nginx serves only `dist/`;
- `nginx/default.conf`: SPA fallback and the `/api/` proxy to the backend container;
- a root `.dockerignore` for the `.` build context;
- a harness test that checks those files;
- `AGENTS.md` (remove the known issue, list the new files) and the spec index.

Out:

- **`backend/package-lock.json` drift** (issue #174 item 2): its own spec and PR.
- **The backend image's build context.** `backend/Dockerfile.back` runs `COPY . .` from `./backend` with no `backend/.dockerignore`, so a `backend/.env` on the build machine would be baked into the image. Goes with the item 2 spec, since both change the backend image build.
- **`Jenkinsfile` and `docker-compose.yml`.** The build command (`docker build -f Dockerfile.front .`), image name, port 80 and the `backend` service name stay the same, so neither changes.
- **TLS, caching headers, gzip tuning.** Not needed to fix the bug; a later issue if wanted.

## Behaviour

`Dockerfile.front`:

1. Stage `build`, `FROM node:26-alpine` (the `.nvmrc` major, same as the backend image), `WORKDIR /app`.
2. Copies `package.json`, `package-lock.json`, `frontend/package.json` and `backend/package.json` (npm workspaces need every workspace manifest to match the lockfile), then runs `npm ci --workspace frontend --ignore-scripts`. `--ignore-scripts` skips the root `prepare` script, which installs git hooks and has no `.git` in the image.
3. Copies `test-support/` (the frontend tests import its fixtures, and `tsc -b` typechecks them) and `frontend/`, and runs `npm run build --workspace frontend` (`tsc -b && vite build`). A type error or build error fails `docker build` with a non-zero exit.
4. Final stage `FROM nginx:alpine`: removes the default html, copies `/app/frontend/dist` from the `build` stage to `/usr/share/nginx/html`, copies `nginx/default.conf` to `/etc/nginx/conf.d/default.conf`, `EXPOSE 80`.

`nginx/default.conf` (one `server` on port 80, root `/usr/share/nginx/html`):

- `location /api/` looks up the backend per request: `resolver 127.0.0.11 valid=10s;` (Docker's DNS), `set $backend backend:8080;`, `rewrite ^/api/(.*)$ /$1 break;` and `proxy_pass http://$backend;`. The rewrite strips `/api` and keeps the query string, the same as the Vite dev proxy. `backend` is the compose service name on `appnet`. Because the name is resolved per request, nginx starts with no backend (`/api/*` then returns 502), and it follows the backend's new address when Jenkins recreates that container.
- `location / { try_files $uri $uri/ /index.html; }` so client-side routes load the app.

`.dockerignore` (root): `**/node_modules`, `**/dist`, `.git`, `**/.env`, `**/.env.*`, `playwright-report`, `test-results`, `.claude/worktrees`.

## Acceptance criteria

- **AC-1:** Given `Dockerfile.front`, when the harness test parses it, then it has a stage `FROM node:26-alpine AS build` that runs `npm ci` and `npm run build --workspace frontend`. Proof: `harness/frontend-image.test.js`
- **AC-2:** Given `Dockerfile.front`, when the harness test parses its last stage, then that stage is `FROM nginx:alpine`, copies `--from=build /app/frontend/dist` to `/usr/share/nginx/html`, and has no `COPY` of `./frontend` or `frontend/` from the build context. Proof: `harness/frontend-image.test.js`
- ~~**AC-3:** Given `nginx/default.conf`, when the harness test reads it, then `location /` has `try_files $uri $uri/ /index.html`, and `Dockerfile.front` copies the file to `/etc/nginx/conf.d/default.conf`.~~ Replaced: [k8s-deploy](k8s-deploy.md) AC-5 checks `try_files` in `nginx/templates/default.conf.template`.
- ~~**AC-4:** Given `nginx/default.conf`, when the harness test reads it, then `location /api/` has `resolver 127.0.0.11`, `set $backend backend:8080;`, `rewrite ^/api/(.*)$ /$1 break;` and `proxy_pass http://$backend;`, and `backend` is a service in `docker-compose.yml`.~~ Replaced: [k8s-deploy](k8s-deploy.md) AC-5 checks the `/api/` proxy, with the resolver and backend host from the environment.
- **AC-5:** Given the root `.dockerignore`, when the harness test reads it, then it lists `**/node_modules`, `**/dist`, `.git`, `**/.env` and `**/.env.*`. Proof: `harness/frontend-image.test.js`
- **AC-6:** Given a machine with Docker, when a human runs `docker build -f Dockerfile.front -t portfolio-front:test . && docker run --rm portfolio-front:test ls /usr/share/nginx/html`, then the build exits 0 and the listing has `index.html` and `assets`, and no `src` or `package.json`. Live procedure.
- **AC-7:** Given that image running with `docker run --rm -d -p 8081:80 --name pf-test portfolio-front:test`, when a human runs `curl -s localhost:8081/ | grep -c '/assets/index-'` and `curl -s -o /dev/null -w '%{http_code}' localhost:8081/blog`, then the first prints `1` or more and the second prints `200`. Live procedure.
- **AC-8:** Given a type error added to any `frontend/src` file, when a human runs the AC-6 build, then `docker build` exits non-zero at the `npm run build` step. Live procedure.
- **AC-9:** Given the AC-7 container running with no backend, when a human runs `curl -s -o /dev/null -w '%{http_code}' localhost:8081/api/blog` and then `docker ps --filter name=pf-test --format '{{.Status}}'`, then the first prints `502` and the second starts with `Up`. Live procedure.

## Open questions

- Add the `/api/` proxy here, or leave the API path to another layer? Default: add it. The Blog page calls the relative `/api/blog`, compose publishes the frontend on port 80 with no other proxy in front, so without it the Blog page fails as soon as the build is served.
- If nginx starts before the `backend` hostname resolves, it exits. Use a `resolver` and variable `proxy_pass` to resolve lazily? Decided: yes (see Decisions).
- Check the built image in CI too? Default: no; CI has no Docker build job today. AC-6 to AC-8 are live procedures a human runs before deploy.

## Decisions

- 2026-12-10: Spec approved as drafted, with the default answers to the open questions, by the repo owner.
- 2026-12-10: The build stage also copies `test-support/`. `tsc -b` includes `tsconfig.test.json`, and `Blog.test.tsx` imports `test-support/fixtures/blog-posts.json`, so without it the build fails. Found while simulating the build stage without Docker; the acceptance criteria are unchanged.
- 2026-12-10: Sam chose to resolve the backend per request. A test run of the image with no backend showed nginx exiting at startup with `host not found in upstream "backend"`, and a fixed upstream also keeps the old address after Jenkins recreates the backend container. AC-4 is reworded to match, and AC-9 is added.

## Dependencies

- None.

## Results

Run on 2026-12-10 at `3902575` (this spec's per-request nginx lookup), on Sam's machine with Docker Desktop (Windows `docker.exe`, WSL checkout):

- **AC-6** (05:04 UTC): pass. The build exits 0. `ls /usr/share/nginx/html` lists `CNAME assets files img index.html manifest.json robots.txt`, with no `src` or `package.json`.
- **AC-7** (05:05 UTC): pass. `grep -c '/assets/index-'` prints `2`, and `/blog` returns `200`.
- **AC-8** (05:05 UTC): pass. With `const x: number = "a";` appended to `frontend/src/main.tsx`, `docker build` exits 1 at `RUN npm run build --workspace frontend` with `error TS2322`.
- **AC-9** (05:05 UTC): pass. With no backend, `/api/blog` returns `502` and `docker ps` shows `Up 10 seconds`.
- Extra check: with a stub `backend` (`python -m http.server 8080`) on a user-defined network, `/api/blog?page=2` reached it as `GET /blog?page=2`. Docker DNS resolved the name, `/api` was stripped and the query string was kept.
- Earlier, with a fixed `proxy_pass http://backend:8080/` like the one #175 shipped: nginx exited at startup with `host not found in upstream "backend"` when no backend ran. That led to the per-request lookup.
