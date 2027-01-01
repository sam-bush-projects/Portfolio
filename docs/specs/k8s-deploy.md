---
status: approved
phase: feature
packages: [root, backend]
---

# Kubernetes deploy

## Problem

The `deploy` job in `images.yml` copies `docker-compose.yml` to a server over SSH and runs `docker compose up`. The owner has moved the target to their kubeadm cluster (control nodes 192.168.86.201 to .203, workers .204 to .206) and dropped Jenkins and the Compose host (2026-12-13). The repo has no Kubernetes manifests. The production Postgres is undocumented, and its only content is the 11 posts that GitHub Pages serves from `js/blog.js` on the `gh-pages` branch. Until this lands, `deploy` fails and nothing serves the self-hosted site.

## Scope

In:

- `k8s/`: a Kustomize folder for namespace `portfolio` with Postgres, backend and frontend;
- `backend/db/seed.sql`: the 11 posts from `gh-pages:js/blog.js`, loaded with `backend/db/schema.sql` when Postgres starts;
- `nginx/templates/default.conf.template` (replaces `nginx/default.conf`) and `Dockerfile.front`: the resolver and backend address come from the environment, so one image works under Docker and Kubernetes;
- `images.yml` `deploy` job: Tailscale, then `kubectl` with the deploy ServiceAccount, instead of SSH and Compose;
- strike through [image-pipeline](image-pipeline.md) AC-5 and [frontend-image](frontend-image.md) AC-3 and AC-4, citing this spec, and move their checks here;
- harness and integration tests, `AGENTS.md`, `backend/AGENTS.md` and the spec index.

Out:

- **Public traffic:** Cloudflare Tunnel, `cloudflared`, DNS and the GitHub Pages switch-off. A later `public-cutover` spec, after this deploys green.
- **Ingress controller, MetalLB address, cert-manager.** Not needed behind the tunnel; a later spec if wanted.
- **Persistent database storage, CloudNativePG, backups.** Every post is in git; a later spec if posts are ever written outside the repo.
- **Cluster setup** (namespace, ServiceAccount, Role, token, subnet router, Tailscale policy). Human steps in the setup walkthrough; agents never touch the cluster or secrets.
- **Multi-arch images.** The nodes' architecture is checked by a human (open question).

## Behaviour

`k8s/kustomization.yaml` sets `namespace: portfolio` and lists `postgres.yaml`, `backend.yaml` and `frontend.yaml`. It has no `Namespace` object, because the deploy identity can't create namespaces. A `configMapGenerator` named `postgres-init` packs `backend/db/schema.sql` (as `01-schema.sql`) and `backend/db/seed.sql` (as `02-seed.sql`). Kustomize only reads files inside `k8s/`, so the deploy job copies both into `k8s/backend/db/` before it applies (git ignores that copy).

- **postgres:** Deployment, 1 replica, `postgres:16-alpine`, `POSTGRES_USER=portfolio`, `POSTGRES_DB=portfolio`, `POSTGRES_PASSWORD` from Secret `postgres-auth` key `password`. Data on an `emptyDir`; `postgres-init` mounted at `/docker-entrypoint-initdb.d`, so every new pod starts with the schema and the 11 posts. Readiness probe `pg_isready -U portfolio`. Service `postgres` on 5432.
- **backend:** Deployment, 2 replicas, `ghcr.io/sam-bush-projects/portfolio-backend`, env `DATABASEHOST=postgres`, `DATABASEPORT=5432`, `DATABASEUSER=portfolio`, `DATABASE=portfolio`, `DATABASEPASSWORD` from `postgres-auth`. Readiness probe TCP 8080. Service `backend` on 8080. Until Postgres is ready the backend may restart; Kubernetes retries it.
- **frontend:** Deployment, 2 replicas, `ghcr.io/sam-bush-projects/portfolio`, env `BACKEND_HOST=backend.portfolio.svc.cluster.local:8080`. Readiness probe HTTP `/` on 80. Service `frontend` on 80.

nginx: `Dockerfile.front` copies the template to `/etc/nginx/templates/default.conf.template` and sets `ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1` and `ENV BACKEND_HOST=backend:8080`. The nginx image's entrypoint fills `${NGINX_LOCAL_RESOLVERS}` from `/etc/resolv.conf` and writes `/etc/nginx/conf.d/default.conf`. `location /api/` keeps `rewrite ^/api/(.*)$ /$1 break;` and `proxy_pass http://$backend;`, with `resolver ${NGINX_LOCAL_RESOLVERS} valid=10s;` and `set $backend ${BACKEND_HOST};`. Under Compose the resolver is Docker's `127.0.0.11` and the host is `backend:8080`, as today. nginx's resolver ignores search domains, hence the full name in Kubernetes.

`deploy` job (master pushes only, environment `production`, 10 min):

1. `tailscale/github-action@v4` with the OAuth secrets and `tags: tag:ci`. The action runs `tailscale up --accept-routes` itself, so the runner reaches the API server through the subnet router.
2. Write `secrets.KUBECONFIG` to `$RUNNER_TEMP/kubeconfig` (mode 600) through an `env:` variable, and export `KUBECONFIG`.
3. Create Secret `postgres-auth` with a random `password` (`openssl rand -hex 24`) only if it doesn't exist; a re-deploy keeps the password.
4. Write a temporary overlay whose `resources` is the repo's `k8s/` and whose `images` set both images' `newTag` to the commit SHA; `kubectl apply -k` it.
5. `kubectl rollout status` for `deployment/postgres`, `deployment/backend` and `deployment/frontend`, each `--timeout=180s`; a timeout fails the job.
6. `kubectl port-forward svc/frontend 8081:80` in the background; check `/` has `<div id="root">` and `/api/blog` returns 200, retrying for up to 60 s; print `ok: /` and `ok: /api/blog`.
7. Always: delete the kubeconfig file.

The job no longer uses `ssh`, `scp`, `docker compose`, `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, `DB_ENV` or `vars.DEPLOY_PATH`. The build job and the smoke test (`compose.smoke.yml`) don't change. `docker-compose.yml` stays for local runs.

Rollback: `kubectl -n portfolio rollout undo deployment/frontend` (and `deployment/backend`), or re-run `Images` on an older `master` commit. Re-runs work only for commits from the 2026-12-23 registry move on; earlier ones push to `ghcr.io/sbush92` and fail. Keep the old `ghcr.io/sbush92` packages public until no rollback needs them.

## Acceptance criteria

- **AC-1:** Given `k8s/kustomization.yaml`, when the harness test parses it, then `namespace` is `portfolio`, `resources` is exactly `postgres.yaml`, `backend.yaml`, `frontend.yaml`, `cloudflared.yaml`, `ingress.yaml` (both added by [public-cutover](public-cutover.md)) and `networkpolicy.yaml` (added by [k8s-hardening](k8s-hardening.md)), no file under `k8s/` has `kind: Namespace`, and the `postgres-init` generator lists `backend/db/schema.sql` and `backend/db/seed.sql`. Proof: `harness/k8s-deploy.test.js`
- **AC-2:** Given the `k8s/` manifests, when the harness test parses them, then `backend` and `frontend` are Deployments with 2 replicas and readiness probes, using `ghcr.io/sam-bush-projects/portfolio-backend` and `ghcr.io/sam-bush-projects/portfolio`; `postgres` is a Deployment with 1 replica, `postgres:16-alpine`, an `emptyDir` data volume and `postgres-init` at `/docker-entrypoint-initdb.d`; and Services `postgres`, `backend` and `frontend` expose 5432, 8080 and 80. Proof: `harness/k8s-deploy.test.js`
- **AC-3:** Given the `k8s/` manifests, when the harness test reads every container's env, then the only password source is a `secretKeyRef` to `postgres-auth` key `password`, no `value:` holds a password, and the frontend sets `BACKEND_HOST=backend.portfolio.svc.cluster.local:8080`. Proof: `harness/k8s-deploy.test.js`
- **AC-4:** Given a fresh Postgres 16 schema, when the integration test applies `backend/db/schema.sql` then `backend/db/seed.sql` and calls `GET /blog` through `createApp`, then it returns 11 posts, the first titled `Time to renew my CompTIA certs again` and the last `The Genesis: Why Start a Blog?`, each with non-empty content. Proof: `backend/test-int/seed.int.test.js`
- **AC-5:** Given `nginx/templates/default.conf.template` and `Dockerfile.front`, when the harness test reads them, then `location /` has `try_files $uri $uri/ /index.html`; `location /api/` has `resolver ${NGINX_LOCAL_RESOLVERS}`, `set $backend ${BACKEND_HOST};`, `rewrite ^/api/(.*)$ /$1 break;` and `proxy_pass http://$backend;`; and the final stage copies the template to `/etc/nginx/templates/default.conf.template` and sets `NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1` and `BACKEND_HOST=backend:8080`. Proof: `harness/k8s-deploy.test.js`
- **AC-6:** Given this PR, when `Images` runs on it, then `build` is green with `ok: /`, `ok: /blog` and `ok: /api/blog` from the unchanged Compose smoke test, so the template works under Docker. Live procedure: `gh pr checks <n>` and the job log.
- **AC-7:** Given the `deploy` job in `images.yml`, when the harness test parses it, then it keeps environment `production`, `timeout-minutes: 10` and `needs: build`; its Tailscale step has `tags: tag:ci` and no `--accept-routes` in `args` (the action passes that flag itself, and a second copy makes `tailscale up` exit 2); a step runs `kubectl apply -k`; it runs `kubectl rollout status` with `--timeout=180s` for all three Deployments; and an `if: always()` step removes the kubeconfig file. Proof: `harness/k8s-deploy.test.js`
- **AC-8:** Given the `deploy` job, when the harness test reads its steps, then no `run:` contains `ssh`, `scp`, `docker compose` or `${{ secrets.`, and the job doesn't reference `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, `DB_ENV` or `DEPLOY_PATH`. Proof: `harness/k8s-deploy.test.js`
- **AC-9:** Given the human setup is done and this PR is merged, when `Images` runs on `master`, then `deploy` is green with `ok: /` and `ok: /api/blog`, and `kubectl -n portfolio get pods` shows 1 postgres, 2 backend and 2 frontend pods Ready. Live procedure, after merge.
- **AC-10:** Given AC-9, when a human runs `kubectl -n portfolio delete pod -l app=postgres` and waits for the new pod to be Ready, then `kubectl -n portfolio port-forward svc/frontend 8081:80` and `curl -s localhost:8081/api/blog` return the same 11 posts. Live procedure, after merge.

## Open questions

- Are the nodes amd64? Default: yes; the images are amd64 only. If not, a multi-arch build is added before AC-9.
- GHCR packages public or private? Default: public (the repo is public), set by a human in each package's settings. If private, this spec adds an image pull Secret.
- Keep `docker-compose.yml`? Default: yes, for local runs; its `restart:` policy and image tags stay as they are.
- Run Postgres as a StatefulSet? Default: no. With `emptyDir` and one replica a Deployment is simpler; a StatefulSet comes with persistent storage, if ever.

## Decisions

- 2026-12-13: Deploy to the kubeadm cluster with GitHub Actions; no Jenkins, no Compose host. By the repo owner.
- 2026-12-15: The API server is `https://k8s.samuelbush.me:6443` on 192.168.86.201 (Pi-hole record). Run Postgres in the cluster, seeded from the posts in `gh-pages:js/blog.js`, for now. By the repo owner.
- 2026-12-16: Spec approved as drafted, with the default answers to the open questions, including striking image-pipeline AC-5 and frontend-image AC-3 and AC-4. By the repo owner (Sam, in the cutover-plan thread).
- 2026-12-16: AC-7 reworded: the Tailscale step must not repeat `--accept-routes`, because `tailscale/github-action` passes it and a second copy failed the first deploy. Agreed by the repo owner.
- 2026-12-16: `k8s.samuelbush.me` now points at the kube-vip VIP 192.168.86.200, held across the three control nodes; the deploy kubeconfig and the Tailscale route use that address. By the repo owner.

- 2026-12-21: AC-1 amended to list `cloudflared.yaml` and `ingress.yaml`, approved by the repo owner with the [public-cutover](public-cutover.md) spec.
- 2026-12-23: Images move from `ghcr.io/sbush92` to `ghcr.io/sam-bush-projects`, because the repo moved to that organization and its `GITHUB_TOKEN` can no longer push to the old packages. Chosen by the repo owner. AC-2 names the new paths; the repo owner confirms that wording by merging the PR.
- 2026-12-25: AC-4 amended to expect the newest post first, because [blog-editorial-style](blog-editorial-style.md) AC-5 reversed the order. Approved by the repo owner (Sam, in the blog-restyle thread, on the decision card).
- 2026-12-26: The seed grew from 11 posts to 17, one for each recent project, at the repo owner's request (Sam, in the blog posts thread). The "11 posts" and newest title in AC-4, and in [blog-editorial-style](blog-editorial-style.md) AC-5, describe the seed when those criteria were written; `seed.int.test.js` expects the current count and newest title.
- 2026-12-29: The seed grew to 18 posts with a measured follow-up on AI Bootstrap, at the repo owner's request (Sam, in the AI Bootstrap deep-dive thread).
- 2026-12-29: The seed grew to 19 posts with one about the site changes since the move, at the repo owner's request (Sam, in the blog update thread). The 2026-12-26 note on AC-4 and AC-5 still applies, and AC-10 returns the current count too.
- 2027-01-01: The seed grew to 20 posts with one about analytics and the consent banner, at the repo owner's request (Sam, in the blog update thread). The 2026-12-26 note on AC-4 and AC-5 still applies.
- 2027-01-01: The seed grew to 21 posts with one about the AI Bootstrap eval pilot and next steps, at the repo owner's request (Sam, in the AI harness post thread). The 2026-12-26 note on AC-4 and AC-5 still applies.
- 2026-12-25: The `deploy` job logs in to Tailscale with a token GitHub signs, not the `TS_OAUTH_*` secrets ([tailscale-oidc](tailscale-oidc.md)). By the repo owner (Sam).

## Dependencies

- [image-pipeline](image-pipeline.md): the build job and smoke test this deploy follows.
- [frontend-image](frontend-image.md): the nginx config this replaces.
- Human setup from the walkthrough: Tailscale policy and subnet router on .201, the `portfolio` namespace with ServiceAccount `github-deploy`, and the `production` secrets `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` and `KUBECONFIG`.

## Results

- **AC-6** (2026-12-16, PR 189 at `6f65ab9`, `Images` run 49736015771): pass. `build` is green; the Compose smoke test with the nginx template logged `ok: /`, `ok: /blog` and `ok: /api/blog`, and `deploy` was skipped.
- **AC-9** (2026-12-16, PR 190 merge `b731694`, `Images` run 49738429732 attempt 7): pass. `deploy` is green: postgres, backend and frontend rolled out, and it logged `ok: /` and `ok: /api/blog`. The repo owner's `kubectl -n portfolio get pods` showed 1 postgres, 2 backend and 2 frontend pods Running and Ready. Earlier attempts failed on human setup (empty `KUBECONFIG` secret, Tailscale route still on an old address, private GHCR packages), not on the repo.
- **AC-9**, repeated after the registry move (2026-12-23, `master` at `2536b9a`, `Images` run 51463888055 attempt 2): pass. `deploy` is green with the `ghcr.io/sam-bush-projects` images: postgres, backend, frontend and cloudflared rolled out, and it logged `ok: /` and `ok: /api/blog`. `kubectl get pods` was not run again; the rollout checks waited for every replica to be ready. Earlier runs since the move failed on human setup (the missing `CLOUDFLARE_TUNNEL_TOKEN` secret), not on the repo.
- AC-10: after merge.
