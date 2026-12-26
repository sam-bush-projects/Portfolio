---
status: approved
phase: feature
packages: [root]
---

# Image pipeline: GitHub Actions builds and deploys

## Problem

Nothing checks the production images before they ship. The `check`, `integration` and `e2e` workflows test the source, but the two images (`ghcr.io/sbush92/portfolio`, `ghcr.io/sbush92/portfolio-backend`) are only built by Jenkins, after merge, on the deploy path. A broken `Dockerfile.front` or `backend/Dockerfile.back`, or an nginx config that won't start, is found in production. Jenkins also runs for every branch and pushes `:latest` from each one, so a feature-branch push can replace the image production pulls. The GHCR push uses a personal access token stored in Jenkins, and the build, test and deploy live in two systems. The owner wants the project on GitHub Actions only.

## Scope

In:

- `.github/workflows/images.yml`: on every PR and on `master`, build both images and smoke-test them together; on `master` only, push them to GHCR with `GITHUB_TOKEN` and deploy them to the web server over Tailscale;
- `compose.smoke.yml`: the smoke-test stack (Postgres 16, the two images);
- `docker-compose.yml`: image tag from `${IMAGE_TAG:-latest}`;
- delete `Jenkinsfile` and `Dockerfile.agent` (the Jenkins SSH agent image);
- [backend-image](backend-image.md) AC-4 checks the `Jenkinsfile`: strike it through, citing this spec, and drop its test;
- a harness test for the files above;
- `AGENTS.md` (product line, architecture, limits, CI list, boundaries, a human setup section) and the spec index.

Out:

- **Making `images` a required check in `.github/rulesets/master.json`.** Add it once the workflow has run green on `master`; a human applies rulesets.
- **Shutting down the Jenkins server and revoking its credentials** (`ghcr-creds` PAT, `agent1` SSH key, `db-env`). Human steps after the first green deploy, listed below.
- **A self-hosted runner on the web server.** Ruled out: the repo is public, and fork PRs could run code on it.
- **TLS, health checks, rollbacks, image signing, multi-arch images.** Later issues if wanted.
- **The Dockerfiles themselves.** Done in [frontend-image](frontend-image.md) and [backend-image](backend-image.md).

## Behaviour

### `.github/workflows/images.yml` (name `Images`)

Triggers: `pull_request` and `push` for `master`, and `workflow_dispatch`. Top-level `permissions: contents: read`. `concurrency: images-${{ github.event_name }}-${{ github.ref }}`, cancelling in progress only for pull requests (a deploy is never cancelled halfway). The event is part of the group because a pull request run that starts after its PR merged has `refs/heads/master` as its ref, and would cancel the deploy.

**Job `build`** (`ubuntu-latest`, 20 min, `contents: read`, plus `packages: write`):

1. Checkout, `docker/setup-buildx-action@v4`, then `docker/build-push-action@v7` twice with `context: .`, `load: true`, `push: false` and the GitHub Actions cache (`type=gha`, scoped per image):
   - `file: Dockerfile.front`, tags `ghcr.io/sam-bush-projects/portfolio:latest` and `:${{ github.sha }}`;
   - `file: backend/Dockerfile.back`, tags `ghcr.io/sam-bush-projects/portfolio-backend:latest` and `:${{ github.sha }}`.
2. Smoke test: `IMAGE_TAG=${{ github.sha }} docker compose -f compose.smoke.yml up -d --wait`, then `curl --fail` with retries for up to 60 s:
   - `http://localhost:8081/` returns 200 and the body contains `<div id="root">`;
   - `http://localhost:8081/blog` returns 200 (SPA fallback);
   - `http://localhost:8081/api/blog` returns 200 (nginx reaches `backend`, which reaches Postgres).
     On failure it prints `docker compose logs`; it always runs `docker compose down -v`.
3. Only if `github.event_name == 'push' && github.ref == 'refs/heads/master'`: `docker/login-action@v4` to `ghcr.io` with `github.actor` and `secrets.GITHUB_TOKEN`, then `docker push` of all four tags.

A PR run, including from a fork, never logs in or pushes: GitHub gives fork PRs a read-only token anyway, and the `if` makes it explicit.

**Job `deploy`** (`needs: build`, 10 min, `permissions: contents: read, packages: read`), only if `github.event_name == 'push' && github.ref == 'refs/heads/master'`, in the GitHub environment `production` (secrets live there; a human can restrict it to `master` and add a required reviewer):

1. Checkout (for `docker-compose.yml`).
2. `tailscale/github-action@v4` with `oauth-client-id: ${{ secrets.TS_OAUTH_CLIENT_ID }}`, `oauth-secret: ${{ secrets.TS_OAUTH_SECRET }}`, `tags: tag:ci`, and `ping: ${{ secrets.DEPLOY_HOST }}`. The runner joins the tailnet as an ephemeral node and leaves when the job ends.
3. SSH setup: writes `secrets.DEPLOY_SSH_KEY` to `~/.ssh/id_ed25519` (mode 600) and `secrets.DEPLOY_KNOWN_HOSTS` to `~/.ssh/known_hosts`; `StrictHostKeyChecking yes`.
4. Deploy, as `ssh $DEPLOY_USER@$DEPLOY_HOST` into `$DEPLOY_PATH` (repo variable `vars.DEPLOY_PATH`, default `/var/lib/jenkins`, today's folder):
   - `scp docker-compose.yml` there;
   - write `secrets.DB_ENV` to `backend/.env` through stdin (`ssh … 'umask 077; cat > backend/.env'`), never as a command-line argument;
   - `docker login ghcr.io` with the job's `GITHUB_TOKEN` through `--password-stdin` (it expires when the job ends);
   - `IMAGE_TAG=${{ github.sha }} docker compose pull`, then `IMAGE_TAG=${{ github.sha }} docker compose up -d`;
   - always (`if: always()`), `rm -f backend/.env` and `docker logout ghcr.io`, as Jenkins does today.
5. Check: `curl --fail` with retries for up to 60 s on `http://$DEPLOY_HOST/` and `/api/blog` over the tailnet.

Secrets never go in a `run:` line as `${{ secrets.* }}`; steps read them from `env:`.

### Other files

`compose.smoke.yml`: service `db` (`postgres:16-alpine`, throwaway user and password, `backend/db/schema.sql` mounted into `/docker-entrypoint-initdb.d/`, `pg_isready` health check); service `backend` (`ghcr.io/sam-bush-projects/portfolio-backend:${IMAGE_TAG:-latest}`, `DATABASE*` variables pointing at `db`, `depends_on: db: condition: service_healthy`); service `frontend` (`ghcr.io/sam-bush-projects/portfolio:${IMAGE_TAG:-latest}`, port `8081:80`, `depends_on: backend`). Test-only values, like `compose.test.yml`; the credential scan must still pass.

`docker-compose.yml`: both images use `${IMAGE_TAG:-latest}`; nothing else changes, so a plain `docker compose up` on the server behaves as today.

### Human setup (once, before the first `master` deploy)

On the web server:

1. Install Tailscale and join the tailnet: `curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up --ssh=false`. Note its MagicDNS name (`tailscale status`).
2. In the Tailscale admin console: add `"tag:ci"` to `tagOwners` and an ACL rule letting `tag:ci` reach the server on port 22 and 80 only; create an OAuth client with the `auth_keys` write scope and tag `tag:ci`.
3. Create a deploy SSH key: `ssh-keygen -t ed25519 -f portfolio-deploy -N ''`, add `portfolio-deploy.pub` to the deploy user's `~/.ssh/authorized_keys`. The deploy user must be in the `docker` group (`jenkins` already is).
4. `ssh-keyscan <server MagicDNS name>` for the known-hosts line.

In GitHub (Settings → Environments → New environment `production`, deployment branches: `master` only), add environment secrets:

| Secret               | Value                                                     |
| -------------------- | --------------------------------------------------------- |
| `TS_OAUTH_CLIENT_ID` | the OAuth client ID                                       |
| `TS_OAUTH_SECRET`    | the OAuth client secret                                   |
| `DEPLOY_HOST`        | the server's MagicDNS name                                |
| `DEPLOY_USER`        | `jenkins` (or a new deploy user)                          |
| `DEPLOY_SSH_KEY`     | contents of `portfolio-deploy` (private key)              |
| `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan`                                   |
| `DB_ENV`             | contents of the backend `.env` (today's Jenkins `db-env`) |

and the repository variable `DEPLOY_PATH` if not `/var/lib/jenkins`. In each GHCR package's settings (Package settings → Manage Actions access), give `sbush92/Portfolio` the Write role, so `GITHUB_TOKEN` can push to the packages Jenkins created. (Not needed since 2026-12-23: see Decisions.)

After the first green deploy: disable the Jenkins job, then delete the Jenkins credentials `ghcr-creds`, `agent1` and `db-env`, and revoke the PAT behind `ghcr-creds` on GitHub.

## Acceptance criteria

- **AC-1:** Given `images.yml`, when the harness test parses it, then it triggers on `pull_request` and `push` for `master`, top-level permissions are `{ contents: read }`, the `build` job has `timeout-minutes: 20` and the `deploy` job has `timeout-minutes: 10` and `needs: build`. Proof: `harness/image-pipeline.test.js`
- **AC-2:** Given `images.yml`, when the harness test parses it, then `build` has two `docker/build-push-action` steps, one with `file: Dockerfile.front` and one with `file: backend/Dockerfile.back`, both with `context: .` and `push: false`. Proof: `harness/image-pipeline.test.js`
- **AC-3:** Given `images.yml`, when the harness test parses it, then the `docker/login-action` step, every step whose `run` contains `docker push`, and the `deploy` job each have an `if` requiring both `github.event_name == 'push'` and `github.ref == 'refs/heads/master'`. Proof: `harness/image-pipeline.test.js`
- **AC-4:** Given `images.yml`, when the harness test parses it, then a step runs `docker compose -f compose.smoke.yml up` before any push step, and the smoke script curls `/`, `/blog` and `/api/blog`. Proof: `harness/image-pipeline.test.js`
- ~~**AC-5:** Given the `deploy` job, when the harness test parses it, then it uses environment `production`, a `tailscale/github-action` step with `tags: tag:ci`, passes `IMAGE_TAG` to `docker compose pull` and `up`, and has an `if: always()` step that removes `backend/.env`.~~ Replaced: [k8s-deploy](k8s-deploy.md) AC-7 and AC-8 check the Kubernetes deploy job.
- **AC-6:** Given `images.yml`, when the harness test reads every `run:` script, then none contains `${{ secrets.`. Proof: `harness/image-pipeline.test.js`
- **AC-7:** Given `compose.smoke.yml`, when the harness test parses it, then it has `db`, `backend` and `frontend` services, both app images use `${IMAGE_TAG:-latest}`, and `db` mounts `backend/db/schema.sql`. Proof: `harness/image-pipeline.test.js`
- **AC-8:** Given `docker-compose.yml`, when the harness test parses it, then both images end in `:${IMAGE_TAG:-latest}`, and the `backend` service name and its `env_file` are unchanged. Proof: `harness/image-pipeline.test.js`
- **AC-9:** Given the repository, when the harness test checks it, then `Jenkinsfile` and `Dockerfile.agent` don't exist and no tracked file outside `docs/` and `harness/` names `Jenkinsfile`. Proof: `harness/image-pipeline.test.js`
- **AC-10:** Given this PR, when the `Images` workflow runs on it, then `build` is green with three passing smoke checks, no step logs in to GHCR, and `deploy` is skipped. Live procedure: `gh pr checks <n>` and the job log.
- **AC-11:** Given a PR whose frontend fails to build (a type error in `frontend/src`), when `Images` runs, then `build` fails. Live procedure: a throwaway draft PR, closed afterwards.
- **AC-12:** Given the human setup is done and this PR is merged, when `Images` runs on `master`, then `docker manifest inspect ghcr.io/sam-bush-projects/portfolio:<merge sha>` and the backend equivalent succeed, `deploy` is green, and `curl -s -o /dev/null -w '%{http_code}' https://samuelbush.me/api/blog` prints `200`. Live procedure, after merge.
- **AC-13:** Given `images.yml`, when the harness test reads its `concurrency`, then a `pull_request` run and a `push` run that both have the ref `refs/heads/master` get different groups, and only `pull_request` runs cancel a run in progress. Proof: `harness/image-pipeline.test.js`

## Open questions

- Keep `:latest` as well as `:<sha>`? Default: yes. A plain `docker compose up` on the server keeps working; deploys pin the SHA, so a rollback is `IMAGE_TAG=<older sha> docker compose up -d` on the server.
- Tailscale OAuth client or OIDC federated identity? Default: OAuth client. It is the documented path for the action; OIDC removes one secret and can follow later.
- Require a reviewer on the `production` environment? Default: no; deploys run on every merge, as with Jenkins. The owner can add one in settings without a code change.
- Run `images` for `docs/**`-only PRs? Default: yes, no path filter. It's the only proof the images still build, and the cache keeps it to a few minutes.
- Smoke-test port? Default: `8081`, so a local run doesn't clash with 80 or 8080.

## Decisions

- 2026-12-10: Use GitHub Actions for build, test and deploy, and remove Jenkins (option B), by the repo owner.
- 2026-12-10: Spec approved as drafted, with the default answers to the open questions, by the repo owner.
- 2026-12-23: Images move from `ghcr.io/sbush92` to `ghcr.io/sam-bush-projects` (see [k8s-deploy](k8s-deploy.md), Decisions). Chosen by the repo owner. AC-12 names the new path; the repo owner confirms that wording by merging the PR.
- 2026-12-25: The `deploy` job logs in to Tailscale with a token GitHub signs, not the `TS_OAUTH_*` secrets ([tailscale-oidc](tailscale-oidc.md)). By the repo owner (Sam).
- 2026-12-26: The concurrency group includes the event (AC-13), after late PR runs cancelled the deploys of PR 263 and PR 269 (`Images` runs 51916692719 and 51918165484). The repo owner confirms the new criterion by merging the PR.

## Dependencies

- [frontend-image](frontend-image.md) (PR #175) and [backend-image](backend-image.md) (PR #176): both images must build from the root context. Merge them first; this branch is stacked on #176.

## Results

- 2026-12-10, WSL2 with Docker 29.4.1 (pre-merge, local): built both images from the root context, then ran the workflow's smoke script with `IMAGE_TAG=smoketest`. Output: `ok: /`, `ok: /blog`, `ok: /api/blog`, exit 0; nginx logged 200 for all three. Not a substitute for AC-10, which needs the CI run.
- **AC-12** (2026-12-24, `master` at `75636fc`, `Images` run 51550775593): pass, on the Kubernetes deploy and the `ghcr.io/sam-bush-projects` images. `docker manifest inspect` exited 0 for both images at that SHA, run without a login from the cloud session once its network allowed `pkg-containers.githubusercontent.com` (config digests `sha256:8e09d99ce8fa…` and `sha256:40d7f8620a15…`), `deploy` is green, and `https://samuelbush.me/api/blog` returned `200` through Cloudflare.
