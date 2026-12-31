---
paths:
  - ".github/workflows/images.yml"
  - "k8s/**"
  - "k8s-admin/**"
  - "nginx/**"
  - "Dockerfile.front"
  - "backend/Dockerfile.back"
  - "{compose.smoke,docker-compose}.yml"
  - ".dockerignore"
  - "backend/db/**"
  - "harness/{image-pipeline,k8s-*,public-cutover,lan-address,*-image}.test.js"
---

# Deploy

Detail behind the Deploy section of `AGENTS.md`. Specs: `docs/specs/image-pipeline.md`, `docs/specs/k8s-deploy.md`, `docs/specs/k8s-hardening.md`, `docs/specs/public-cutover.md`, `docs/specs/tailscale-oidc.md`.

`.github/workflows/images.yml` deploys every push to `main` to the kubeadm cluster at home. There is no Jenkins and no Compose host.

1. `build` builds both images from the root context, runs `compose.smoke.yml` and checks `/`, `/blog` and `/api/blog` on port 8081, then pushes `:latest` and `:<sha>` to `ghcr.io/sam-bush-projects/portfolio` and `portfolio-backend` with `GITHUB_TOKEN`. The cluster pulls without a login, so both packages must be public; GHCR creates a package private, so a human changes it once after the first push and re-runs the failed `deploy` job.
2. `deploy` (environment `production`) joins the tailnet as `tag:ci` with `--accept-routes`, logging in with a token that GitHub signs for the run (workload identity federation, no stored secret), writes `KUBECONFIG` (ServiceAccount `github-deploy`, namespace `portfolio` only), creates Secret `postgres-auth` once, applies Secret `cloudflared-token` from `CLOUDFLARE_TUNNEL_TOKEN`, applies `k8s/` with both images pinned to the commit SHA, waits for the four rollouts (180 s each), checks `/` and `/api/blog` through `kubectl port-forward`, and removes the kubeconfig.

All four Deployments and the smoke stack run non-root with a read-only root and no capabilities (spec: `docs/specs/k8s-hardening.md`); a new writable path needs an `emptyDir` in `k8s/` and a matching `tmpfs` in `compose.smoke.yml`. `k8s/networkpolicy.yaml` blocks every connection it doesn't list, so a new pod or a new connection needs a rule there; `docs/cluster-access.md` (Network policies) has the checks and the undo.

PR runs only build and smoke-test; they never log in, push or deploy. Rollback: `kubectl -n portfolio rollout undo deployment/frontend` (and `deployment/backend`, `deployment/postgres` or `deployment/cloudflared`; needs an admin login, see `docs/cluster-access.md`), or re-run `Images` on an older `main` commit. Re-runs work only for commits from the 2026-12-23 registry move on; earlier ones push to `ghcr.io/sbush92` and fail. A run from before `master` became `main` (December 2026) keeps the ref `refs/heads/master`, so its re-run fails at the Tailscale login: revert on `main` instead. Keep the old `ghcr.io/sbush92` packages public until no rollback needs them. Once the old Tailscale secrets and OAuth client are removed, a re-run on a commit from before the change to the signed token fails at the login, because a re-run uses that commit's workflow. To roll back past that change, revert on `main` or use `kubectl rollout undo`. Public traffic for samuelbush.me comes in through a Cloudflare Tunnel (`cloudflared`, two pods) to Traefik and the Ingress `portfolio`; no router ports are open (spec: `docs/specs/public-cutover.md`). The public hostnames, cutover and rollback are set in the Cloudflare dashboard. Postgres keeps no data of its own: every new pod loads `backend/db/schema.sql` and `seed.sql`, so a new blog post is a PR to `seed.sql`.

**Human setup (once):** the Production deploy table in `docs/setup.md`. A human applies `k8s-admin/` (the `github-deploy` identity) with `docs/cluster-access.md`; CI never does. Agents never set secrets or touch the cluster.
