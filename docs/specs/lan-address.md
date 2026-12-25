---
status: approved
phase: feature
packages: [root]
---

# LAN address for the site

## Problem

The site runs on the home cluster, but its `frontend` Service is internal to the cluster (ClusterIP). The only way to look at it from the home network is a `kubectl port-forward` on the admin machine, which stops when the terminal closes. The repo owner wants a fixed LAN address to check the site before and after the public cutover.

## Scope

In:

- a LoadBalancer Service `frontend-lan` in `k8s/frontend.yaml`, port 80 to the frontend pods, pinned by MetalLB to 192.168.86.240;
- a harness test for it;
- the spec index;
- the AC-9 result in [k8s-deploy](k8s-deploy.md).

Out:

- **A NodePort or an ingress controller.** The network plan reserves 192.168.86.240 to .250 for MetalLB, so the site takes one of those.
- **The Pi-hole DNS name.** A human adds it (for example `portfolio.lan` → 192.168.86.240).
- **Installing or configuring MetalLB.** Already on the cluster, with a pool covering .240 to .250.
- **The public cutover.** A later `public-cutover` spec.

## Behaviour

`k8s/frontend.yaml` gains a second Service:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: frontend-lan
  annotations:
    metallb.io/loadBalancerIPs: 192.168.86.240
    metallb.universe.tf/loadBalancerIPs: 192.168.86.240
spec:
  type: LoadBalancer
  selector:
    app: frontend
  ports:
    - port: 80
      targetPort: 80
```

MetalLB assigns 192.168.86.240 and announces it on the LAN, so `http://192.168.86.240/` serves the site. Both annotation prefixes are set, so older and newer MetalLB releases read it. If the address isn't in a MetalLB pool or is taken, the Service stays `<pending>` and `kubectl -n portfolio describe svc frontend-lan` shows why; the deploy doesn't wait on it. The ClusterIP `frontend` Service, used by the deploy's port-forward check, is unchanged. The deploy identity can already create Services in `portfolio`.

## Acceptance criteria

- **AC-1:** Given `k8s/frontend.yaml`, when the harness test parses it, then a Service `frontend-lan` has `type: LoadBalancer`, selector `app: frontend`, one port with `port: 80` and `targetPort: 80`, and the annotations `metallb.io/loadBalancerIPs` and `metallb.universe.tf/loadBalancerIPs` both set to `192.168.86.240`; and the `frontend` Service has no `type` other than `ClusterIP`. Proof: `harness/lan-address.test.js`
- **AC-2:** Given this PR is merged and `Images` deploys it, when a human runs `kubectl -n portfolio get svc frontend-lan` and a browser on the home network opens `http://192.168.86.240/blog`, then the Service's EXTERNAL-IP is `192.168.86.240` and the Blog page lists the 11 posts. Live procedure, after merge.

## Open questions

- Which address? Default: 192.168.86.240, the first in the MetalLB range from the repo owner's network plan.

## Decisions

- 2026-12-17: Give the site its own LAN address, MetalLB 192.168.86.240, rather than a NodePort. By the repo owner (Sam, in the cutover-plan thread).

- 2026-12-25: Spec approved by the repo owner (Sam, in the cutover-plan thread, on the wrap-up card). This came after PR 192 merged it as a draft.

## Dependencies

- [k8s-deploy](k8s-deploy.md): the manifests and deploy job this extends.

## Results

- AC-2 (pending): on 2026-12-21, `frontend-lan` had EXTERNAL-IP 192.168.86.240, and `/` and `/blog` on `http://192.168.86.240` returned 200 from the LAN (cluster-setup session). That doesn't yet show the 11 posts, because the SPA fallback returns 200 for `/blog` either way. Still to do: open `http://192.168.86.240/blog` at home and count the posts.
