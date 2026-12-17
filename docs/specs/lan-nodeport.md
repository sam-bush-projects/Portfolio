---
status: draft
phase: feature
packages: [root]
---

# LAN address for the site

## Problem

The site runs on the home cluster, but its `frontend` Service is internal to the cluster (ClusterIP). The only way to look at it from the home network is a `kubectl port-forward` on the admin machine, which stops when the terminal closes. The repo owner wants a fixed LAN address to check the site before and after the public cutover.

## Scope

In:

- a NodePort Service `frontend-lan` in `k8s/frontend.yaml`, port 80 to the frontend pods, on node port 30080;
- a harness test for it;
- the spec index;
- the AC-9 result in [k8s-deploy](k8s-deploy.md).

Out:

- **A LoadBalancer IP (MetalLB) or an ingress controller.** Not needed for one LAN check; the cutover plan reaches the site through Cloudflare Tunnel.
- **The public cutover.** A later `public-cutover` spec.

## Behaviour

`k8s/frontend.yaml` gains a second Service:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: frontend-lan
spec:
  type: NodePort
  selector:
    app: frontend
  ports:
    - port: 80
      targetPort: 80
      nodePort: 30080
```

kube-proxy opens TCP 30080 on every node, so `http://192.168.86.204:30080` (or any node's address, or the VIP .200) serves the site on the LAN. The ClusterIP `frontend` Service, used by the deploy's port-forward check, is unchanged. The deploy identity can already create Services in `portfolio`.

## Acceptance criteria

- **AC-1:** Given `k8s/frontend.yaml`, when the harness test parses it, then a Service `frontend-lan` has `type: NodePort`, selector `app: frontend`, and one port with `port: 80`, `targetPort: 80` and `nodePort: 30080`; and the `frontend` Service has no `type` other than `ClusterIP`. Proof: `harness/lan-nodeport.test.js`
- **AC-2:** Given this PR is merged and `Images` deploys it, when a browser on the home network opens `http://192.168.86.204:30080/blog`, then the Blog page lists the 11 posts. Live procedure, after merge.

## Open questions

- Node port 30080? Default: 30080 (inside the default 30000–32767 range, easy to remember).

## Decisions

- 2026-12-17: Add a NodePort Service for LAN access, by the repo owner (Sam, in the cutover-plan thread).

## Dependencies

- [k8s-deploy](k8s-deploy.md): the manifests and deploy job this extends.

## Results

Live-procedure results, recorded after merge.
