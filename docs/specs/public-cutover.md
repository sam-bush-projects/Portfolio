---
status: implemented
phase: feature
packages: [root]
---

# Public cutover through Cloudflare Tunnel

## Problem

samuelbush.me is still served by GitHub Pages. The site now runs on the home cluster (see [k8s-deploy](k8s-deploy.md)), reachable only on the LAN at 192.168.86.240. The repo owner wants the public address served from the cluster without opening router ports or exposing the home IP.

## Scope

In:

- `k8s/cloudflared.yaml`: a `cloudflared` Deployment (2 replicas, `cloudflare/cloudflared:2026.12.2`) that runs a remotely managed tunnel from the token in Secret `cloudflared-token`;
- `k8s/ingress.yaml`: an Ingress `portfolio` with `ingressClassName: traefik` routing `samuelbush.me` and `www.samuelbush.me` to Service `frontend` port 80;
- both files listed in `k8s/kustomization.yaml`, amending [k8s-deploy](k8s-deploy.md) AC-1 from three files to five;
- `images.yml` deploy job: create or update Secret `cloudflared-token` from the `production` secret `CLOUDFLARE_TUNNEL_TOKEN`, and wait for the `cloudflared` rollout too;
- harness tests, the spec index, `AGENTS.md` (Deploy) and the cutover plan doc.

Out:

- **Cloudflare account, zone, tunnel and DNS.** Human steps (below); agents never touch them.
- **TLS inside the cluster.** Cloudflare terminates HTTPS at its edge; the tunnel reaches Traefik over HTTP inside the cluster. cert-manager stays unused by this site.
- **A www → apex redirect.** Both names serve the site; a Cloudflare redirect rule can come later.
- **A Postgres PVC.** Postgres reseeds from `seed.sql` on every start by design (k8s-deploy).
- **Removing GitHub Pages.** Kept as rollback for two weeks after AC-6, then a human removes the custom domain.

## Behaviour

Traffic: visitor → Cloudflare edge (HTTPS) → tunnel → `cloudflared` pods → Traefik Service → Ingress `portfolio` → Service `frontend` → nginx → `/api/` to the backend.

`cloudflared` runs `tunnel --no-autoupdate --metrics 0.0.0.0:2000 run` with `TUNNEL_TOKEN` from Secret `cloudflared-token` key `token`. Its readiness probe is `GET /ready` on port 2000. Requests 10m CPU and 32Mi memory, limit 128Mi, because the workers have about 1 GiB free each. The tunnel's public hostnames and their target (Traefik's in-cluster address, for example `http://traefik.traefik.svc.cluster.local:80`) are set in the Cloudflare dashboard, not in the repo.

Deploy job, before `kubectl apply -k`: if `CLOUDFLARE_TUNNEL_TOKEN` is set, run `kubectl create secret generic cloudflared-token --from-literal=token=… --dry-run=client -o yaml | kubectl apply -f -`, so a rotated token replaces the old one; if it is empty, fail with `::error::CLOUDFLARE_TUNNEL_TOKEN is not set`. After the three existing rollouts, `kubectl rollout status deployment/cloudflared --timeout=180s`.

### Human steps, in order

1. Add samuelbush.me to Cloudflare (Free plan); check the imported DNS records match Namecheap's, including any mail records.
2. At Namecheap, set the nameservers to the two Cloudflare gives; wait until Cloudflare shows the zone Active. The site is still GitHub Pages at this point.
3. In Cloudflare Zero Trust → Networks → Tunnels, create tunnel `portfolio` (cloudflared type) and copy its token into the `production` secret `CLOUDFLARE_TUNNEL_TOKEN`.
4. Add `networking.k8s.io` `ingresses` (get, list, watch, create, update, patch) to Role `github-deploy` in `portfolio`.
5. Merge this PR. The deploy starts `cloudflared`; the tunnel shows Healthy with 2 connectors.
6. **Cutover:** in the tunnel, add public hostnames `samuelbush.me` and `www.samuelbush.me` with service `http://<traefik service>.<namespace>.svc.cluster.local:80`. Cloudflare replaces the GitHub Pages records with tunnel records.
7. **Rollback:** delete the two public hostnames and restore the GitHub Pages records (A records 185.199.108.153, .109.153, .110.153, .111.153 and `www` CNAME `sbush92.github.io`).

## Acceptance criteria

- **AC-1:** Given `k8s/cloudflared.yaml`, when the harness test parses it, then Deployment `cloudflared` has 2 replicas, image `cloudflare/cloudflared:2026.12.2`, args `tunnel --no-autoupdate --metrics 0.0.0.0:2000 run`, env `TUNNEL_TOKEN` only from secretKeyRef `cloudflared-token`/`token`, a readiness probe `GET /ready` on 2000, and a memory limit. Proof: `harness/public-cutover.test.js`
- **AC-2:** Given `k8s/ingress.yaml`, when the harness test parses it, then Ingress `portfolio` has `ingressClassName: traefik` and rules for `samuelbush.me` and `www.samuelbush.me`, each sending path `/` (Prefix) to Service `frontend` port 80, and no `tls` section. Proof: `harness/public-cutover.test.js`
- **AC-3:** Given `k8s/kustomization.yaml`, when the harness test reads it, then its resources are exactly `backend.yaml`, `cloudflared.yaml`, `frontend.yaml`, `ingress.yaml`, `networkpolicy.yaml` (added by [k8s-hardening](k8s-hardening.md)) and `postgres.yaml`. Proof: `harness/public-cutover.test.js` (and k8s-deploy AC-1, amended)
- **AC-4:** Given `images.yml`, when the harness test reads the deploy job, then a step before `kubectl apply -k` reads `secrets.CLOUDFLARE_TUNNEL_TOKEN` through `env`, fails with `CLOUDFLARE_TUNNEL_TOKEN is not set` when it is empty, and applies Secret `cloudflared-token` with `--dry-run=client -o yaml | kubectl apply -f -`; and the rollout step waits for `deployment/cloudflared`. Proof: `harness/public-cutover.test.js`
- **AC-5:** Given human steps 1 to 5 and this PR merged, when `Images` runs on `master`, then `deploy` is green and the Cloudflare tunnel `portfolio` shows Healthy with 2 connectors. Live procedure, after merge.
- **AC-6:** Given AC-5 and human step 6, when someone off the home network runs `curl -sI https://samuelbush.me/` and `curl -s https://samuelbush.me/api/blog`, then the first is `200` without a `server: GitHub.com` header and the second returns the 11 posts; the same holds for `www.samuelbush.me`. Live procedure, after merge.

## Open questions

- Route the tunnel through Traefik or straight to Service `frontend`? Default: Traefik, so later sites on the cluster share the same tunnel and Ingress rules.
- Remotely managed tunnel (token, dashboard hostnames) or locally managed (credentials file and config in the repo)? Default: remotely managed; one secret, and the cutover and rollback are dashboard clicks.

## Decisions

- 2026-12-21: Public traffic through Cloudflare Tunnel, not router port forwards. By the repo owner (Sam, in the cutover-plan thread).

- 2026-12-21: Spec approved as drafted, with the default answers to the open questions (through Traefik; remotely managed tunnel) and the k8s-deploy AC-1 amendment. By the repo owner (Sam, in the cutover-plan thread).

## Dependencies

- [k8s-deploy](k8s-deploy.md): the manifests and deploy job this extends; its AC-1 is amended here.
- Cluster setup: Traefik as default IngressClass `traefik` (installed 2026-12-21).

## Results

- **AC-5** (2026-12-24, `Images` run 51463888055 attempt 2 on master): pass. `deploy` created Secret `cloudflared-token`, Deployment `cloudflared` and Ingress `portfolio`; all four rollouts completed and it logged `ok: /` and `ok: /api/blog`. The Cloudflare dashboard showed tunnel `portfolio` Healthy with 2 connectors (cloudflared 2026.12.2) and 2 routes, `samuelbush.me` and `www.samuelbush.me` (screenshot from the repo owner).
- **AC-6** (2026-12-25 06:00 UTC, from an Anthropic cloud session, off the home network): pass. `curl -sI https://samuelbush.me/` returned `HTTP/2 200` with `server: cloudflare` (no `server: GitHub.com`), and `curl -s https://samuelbush.me/api/blog` returned 11 posts. For `www.samuelbush.me`: on 2026-12-24 at 08:53 UTC another project session got 200 for `/` without the GitHub Pages header, and on 2026-12-25 the repo owner opened `https://www.samuelbush.me/blog` and saw the 11 posts listed. The repo owner removed GitHub Pages on 2026-12-24.
