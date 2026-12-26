---
status: implemented
phase: feature
packages: [root]
---

# Kubernetes hardening

## Problem

The site runs on the home cluster and is built to take public traffic through a Cloudflare Tunnel, but its pods use Kubernetes' defaults. Postgres, nginx and the API start as root with a writable disk and default capabilities, and every pod gets an API token it never uses. `k8s/` has no NetworkPolicy, so a compromised pod can reach the database, the rest of the cluster and the home LAN. The deploy ServiceAccount's Role exists only on the cluster, so nobody can review it in git.

## Scope

In:

- security contexts for the four Deployments in `k8s/`, and the same limits in `compose.smoke.yml`, so CI runs the real images under them;
- `k8s-admin/`: namespace, ServiceAccount, Role and RoleBinding for the deploy identity, applied by a human and never by CI;
- `docs/cluster-access.md`: how to apply `k8s-admin/`, create the limited kubeconfig and turn on Pod Security enforcement;
- `k8s/networkpolicy.yaml`: default deny, plus only the flows the site needs. This amends [k8s-deploy](k8s-deploy.md) AC-1 and [public-cutover](public-cutover.md) AC-3 from five files to six.

Out:

- **New public exposure.** The tunnel, the Ingress and the LAN address stay as they are.
- **Installing or changing the CNI.** NetworkPolicy does nothing without a CNI that enforces it; a human checks that (open question).
- **Image digests, action SHA pins and image scanning.** A later supply-chain spec.
- **API behaviour** (`cors()`, error messages, the `/test` routes). A later backend spec.
- **Other namespaces, nodes, the router and VLANs.** Not in this repo.

## Behaviour

**Pods (slice 1).** Every Deployment sets `automountServiceAccountToken: false`, `runAsNonRoot: true` and `seccompProfile: RuntimeDefault` on the pod, and `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true` and `capabilities.drop: [ALL]` on the container. Writable paths are `emptyDir` volumes:

| Deployment    | UID:GID     | Writable paths                                            | Also                                                                      |
| ------------- | ----------- | --------------------------------------------------------- | ------------------------------------------------------------------------- |
| `frontend`    | 101:101     | `/etc/nginx/conf.d`, `/var/cache/nginx`, `/run`           | pod sysctl `net.ipv4.ip_unprivileged_port_start: "0"` to keep port 80     |
| `backend`     | 1000:1000   | none                                                      |                                                                           |
| `postgres`    | 70:70       | `/var/lib/postgresql/data`, `/var/run/postgresql`, `/tmp` | `fsGroup: 70`; `PGDATA=/var/lib/postgresql/data/pgdata`, a folder it owns |
| `cloudflared` | 65532:65532 | none                                                      |                                                                           |

Ports, Services, images, replicas, probes and memory limits don't change. That sysctl is on the Pod Security `restricted` allow-list.

**Deploy identity (slice 2).** `k8s-admin/` is outside `k8s/`, so `kubectl apply -k` in CI never touches it. The Role covers only what `images.yml` does in `portfolio`: Deployments, Services, ConfigMaps, Ingresses and NetworkPolicies (get, list, watch, create, patch); Secrets (create; get and patch only for `postgres-auth` and `cloudflared-token`); Pods (get, list, watch) and `pods/portforward` (create). It has no wildcards, no `delete`, and no ClusterRole. Anyone who can create pods in a namespace can still mount its Secrets, so the kubeconfig stays sensitive.

The namespace carries `pod-security.kubernetes.io/warn` and `audit` set to `restricted`. A human adds `enforce: restricted` after slice 1 is live, so enforcement never blocks a running site.

**Network (slice 3).** One policy denies all ingress and egress in `portfolio`. The others allow:

| Pod           | From                 | To                                                                                 |
| ------------- | -------------------- | ---------------------------------------------------------------------------------- |
| `frontend`    | anyone, TCP 80       | `backend` TCP 8080, cluster DNS                                                    |
| `backend`     | `frontend`, TCP 8080 | `postgres` TCP 5432, cluster DNS                                                   |
| `postgres`    | `backend`, TCP 5432  | nothing                                                                            |
| `cloudflared` | nobody               | Traefik pods, cluster DNS, and TCP and UDP 7844 outside the private address ranges |

`frontend` accepts port 80 from anyone because Traefik and the LAN address both send to it and the pages are public. Cluster DNS means pods labelled `k8s-app: kube-dns` in `kube-system`; Traefik means pods labelled `app.kubernetes.io/name: traefik` in any namespace.

The live Role must allow NetworkPolicies before slice 3 merges, or the deploy fails. Rollback, by a cluster admin: `kubectl -n portfolio delete networkpolicy --all`, then revert the PR.

## Acceptance criteria

- **AC-1:** Given the `k8s/` manifests, when the harness test parses them, then every Deployment has the pod and container settings, UID, GID and writable paths in Behaviour, and no container adds a capability, runs privileged or uses a host namespace. Proof: `harness/k8s-hardening.test.js`
- **AC-2:** Given `compose.smoke.yml`, when the harness test parses it, then `db`, `backend` and `frontend` run with the same UID and GID, `read_only: true`, `cap_drop: [ALL]` and `no-new-privileges`. Proof: `harness/k8s-hardening.test.js`
- **AC-3:** Given the slice 1 PR, when `Images` runs on it, then `build` is green with `ok: /`, `ok: /blog` and `ok: /api/blog`. Live procedure: read the job log.
- **AC-4:** Given slice 1 is merged and deployed, when a human runs `kubectl -n portfolio get pods` and `kubectl -n portfolio exec deploy/postgres -- id -u`, then all seven pods are Ready and the second prints `70`. Live procedure, after merge.
- **AC-5:** Given `k8s-admin/`, when the harness test parses it, then the Role `github-deploy` has exactly the rules in Behaviour, no rule has `*` or `delete`, there is no ClusterRole or ClusterRoleBinding, no Secret holds data, and `k8s/kustomization.yaml` doesn't reference the folder. Proof: `harness/k8s-hardening.test.js`
- **AC-6:** Given `docs/cluster-access.md`, when the harness test reads it, then it has the commands to apply `k8s-admin/`, create the kubeconfig, set `enforce=restricted` and check that the CNI enforces NetworkPolicy, and it holds no token, certificate or IP address. Proof: `harness/k8s-hardening.test.js`
- **AC-7:** Given a human applied `k8s-admin/`, when they use the new kubeconfig, then `kubectl auth can-i create networkpolicies -n portfolio` prints `yes`, and `kubectl auth can-i get secrets -n kube-system` and `kubectl auth can-i '*' '*'` print `no`. Live procedure.
- **AC-8:** Given `k8s/networkpolicy.yaml`, when the harness test parses it, then a policy with an empty pod selector denies both directions, the others allow exactly the flows in Behaviour, and `k8s/kustomization.yaml` lists the file. Proof: `harness/k8s-hardening.test.js`
- **AC-9:** Given slice 3 is deployed, when a human runs `kubectl -n portfolio exec deploy/frontend -- nc -z -w 3 postgres 5432`, then it fails; and `curl -s https://samuelbush.me/api/blog` and the LAN address's `/api/blog` still return the 11 posts. Live procedure, after merge.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                    | What ships                                                                    | Est. core lines |
| --- | ---------------------- | ----------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: all four Deployments run locked down, proved in CI and live | 300             |
| 2   | AC-5, AC-6, AC-7       | The deploy identity in git and the kubeconfig guide                           | 300             |
| 3   | AC-8, AC-9             | Default-deny network policies; needs the slice 2 Role on the cluster first    | 250             |

Slice 1 touches five config files because the same settings must hold in every Deployment and in the smoke test.

## Open questions

- Which CNI does the cluster run, and does it enforce NetworkPolicy? Default: assume it does and prove it with AC-9. Plain Flannel doesn't; then slice 3 waits.
- Do Traefik and DNS pods carry the labels in Behaviour? Default: yes (Traefik's Helm chart and kubeadm set them). A human checks before slice 3 merges, because a wrong Traefik label takes the public site down.
- Should `frontend` accept port 80 from anyone, or only Traefik and the LAN? Default: anyone; a narrower rule would put LAN addresses in a public repo and depends on how MetalLB traffic is translated.

## Decisions

- 2026-12-24: Spec approved as drafted, with the default answers to the open questions and the amendments to k8s-deploy AC-1 and public-cutover AC-3. By the repo owner (Sam, on the decision card in the cluster-hosting thread).
- 2026-12-25: The deploy token lasts one year and is renewed by hand, instead of a token Secret that never expires. By the repo owner (Sam, approving the slice 2 plan).

## Dependencies

- [k8s-deploy](k8s-deploy.md) and [public-cutover](public-cutover.md): the manifests and deploy job this hardens; one criterion in each is amended in slice 3.
- [image-pipeline](image-pipeline.md): the smoke test.

## Results

- 2026-12-24, spike in a cloud container (Docker, not Kubernetes): `postgres:16-alpine`, `nginx:alpine` with the repo's template, and the API on `node:26-alpine` ran together with the UIDs, writable paths and sysctl above, a read-only root and no capabilities. `/` returned 200 and `/api/blog` returned 11 posts. `cloudflared` was not run; its image already sets user 65532.
- 2026-12-24, slice 1 before its PR, on a throwaway kind cluster (Kubernetes v1.37.0) with `enforce=restricted` on the namespace: the manifests from `master` were applied first, then these. Postgres, the API and nginx rolled out, ran as 70, 1000 and 101 with a read-only root and no API token, and `/api/blog` returned the 11 posts. The images were stand-ins built from the same final stages. `cloudflared` passed the `restricted` check, and in Docker it started as 65532 with a read-only root and no capabilities, but it has not connected to Cloudflare this way.
- **AC-3** (2026-12-24, PR 213, `Images` run 51652079261): pass. `build` is green and logged `ok: /`, `ok: /blog` and `ok: /api/blog`.
- **AC-4** (2026-12-25, after the merge of PR 213, `Images` run 51653065294): pass. The repo owner's `kubectl -n portfolio get pods` showed 1 postgres, 2 backend, 2 frontend and 2 cloudflared pods Running and Ready, and `id -u` in postgres printed `70`.
- 2026-12-25, open questions, from the repo owner's `kubectl get pods`: the CNI is Cilium. Two Traefik pods carry `app.kubernetes.io/name: traefik`, and two CoreDNS pods carry `k8s-app: kube-dns`. Whether Cilium enforces policies here is not checked yet; AC-9 proves it.
- 2026-12-25, slice 2 before its PR, on a throwaway kind cluster (Kubernetes v1.35.0) that started with a copy of the live Role: the commands in [cluster-access](../cluster-access.md) ran as written, except the `gh` ones. The new kubeconfig answered AC-7's checks with `yes`, `no`, `no`. With it, the `deploy` steps of `images.yml` passed twice with the images from `master`, up to `ok: /` and `ok: /api/blog`; the `cloudflared` rollout was left out, because it needs a real tunnel token. Pod logs, ReplicaSets, other Secrets and `rollout undo` were refused. The CNI check printed `reachable` before and after the policy, because kind's CNI could not load its rules in that container, so its `blocked` result has not been seen.
- **AC-7** (2026-12-25, after the merge of PR 232): pass. The repo owner applied `k8s-admin/github-deploy.yaml` with an admin login. With the new kubeconfig, `kubectl auth can-i create networkpolicies -n portfolio` printed `yes`, and `kubectl auth can-i get secrets -n kube-system` and `kubectl auth can-i '*' '*'` printed `no`; `list secrets -n portfolio` also printed `no`. The old token Secret is deleted, and `deploy` has been green since with the new kubeconfig (`Images` run 51867290658). The token expires on 2027-12-25.
- 2026-12-25, CNI enforcement: with a default-deny policy in another namespace of the same cluster, the repo owner's probe pod in `default` could not reach that namespace's API, Postgres or Redis, while the API kept answering through Traefik. So Cilium enforces NetworkPolicy here; AC-9 still proves slice 3's own rules.
- 2026-12-26, slice 3 before its PR, on a throwaway two-node kind cluster (Kubernetes v1.35.0, Cilium 1.20.6 without kube-proxy): the manifests ran with the published images, a stand-in Traefik and a `cloudflared` pod that held a shell instead of the tunnel. The deploy ServiceAccount could apply the policies, and `default-deny` was created last. With them, `/api/blog` returned the 11 posts from `cloudflared` through Traefik, and `cloudflared` reached a public address on TCP and UDP 7844. Every other probe worked without the policies and was blocked with them: `frontend` to Postgres, `cloudflared` to the API server, Postgres and TCP 443 outside, `frontend`, `backend` and `cloudflared` to a private address, and another namespace to `backend` and Postgres. All four rollouts and the `port-forward` check passed with the policies on, and `delete networkpolicy --all` undid them. The real tunnel, Traefik and LAN address were not part of it; AC-9 proves those.
- **AC-9** (2026-12-26, after the merge of PR 263, `Images` run 51919722891): pass. The repo owner's output listed the five policies. From `frontend`, `nc` reached `backend:8080` and was blocked on `postgres:5432`. The LAN address and `https://samuelbush.me/api/blog` each returned the 11 posts. After a restart of `cloudflared`, both of its pods rolled out, `samuelbush.me` still returned the 11 posts and `https://jobs.samuelbush.me/healthz` returned `{"status":"ok"}`.
- 2026-12-26: the policies went live with the deploy of PR 280, because the deploys of PR 263 and PR 269 were cancelled. PR 279 fixed the cause ([image-pipeline](image-pipeline.md) AC-13).
- 2026-12-26: the repo owner set `pod-security.kubernetes.io/enforce=restricted` on the namespace. The server dry run before it printed no warnings.
