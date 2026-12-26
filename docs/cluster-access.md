# Cluster access

How a human gives GitHub Actions its limited access to the cluster. Spec: [k8s-hardening](specs/k8s-hardening.md). The state of each step is in [setup.md](setup.md).

- Run everything with your admin login, from the root of an up-to-date Portfolio checkout, unless a command names another kubeconfig. `kubectl` can't find `k8s-admin/` from any other folder.
- The repository is public: keep kubeconfigs, tokens and saved cluster output outside it.
- Agents never run these commands.

## Before you apply

Check that you are on the right cluster, and save the live Role:

```bash
kubectl config current-context
kubectl -n portfolio get role github-deploy -o yaml > ~/github-deploy-role.before.yaml
```

If a later deploy fails with `Forbidden`, put the old Role back. The two lines removed here would make the API server refuse the saved copy:

```bash
grep -vE '^  (resourceVersion|uid):' ~/github-deploy-role.before.yaml | kubectl replace -f -
```

Look for other bindings and old tokens:

```bash
kubectl get rolebindings,clusterrolebindings -A -o wide | grep github-deploy
kubectl -n portfolio get secrets --field-selector type=kubernetes.io/service-account-token -o custom-columns='NAME:.metadata.name,ACCOUNT:.metadata.annotations.kubernetes\.io/service-account\.name'
```

- Any other binding that points at the ServiceAccount `github-deploy`, in any namespace or cluster-wide, keeps its rights after the apply. Delete it after you apply.
- A binding named `github-deploy` that points at another role makes the apply fail, because `roleRef` can't change. Delete it just before you apply.
- A token Secret for `github-deploy` never expires. Delete it after the new kubeconfig works.

See what will change. `kubectl diff` exits 1 when there are differences:

```bash
kubectl diff -f k8s-admin/
```

## Apply

Do this while no `Images` deploy is running:

```bash
kubectl apply -f k8s-admin/
```

CI never does this. It takes effect at once, also for the kubeconfig CI already uses. From now on `kubectl rollout undo` needs your admin login, because the Role can't read ReplicaSets.

## Create the kubeconfig

Needs `jq`. Run all of this section in one shell.

First type the API server's URL. A GitHub runner must be able to reach it over Tailscale, so use the address that the Decisions in [k8s-deploy](specs/k8s-deploy.md) name for the deploy kubeconfig, with port 6443. Your admin kubeconfig may use a name that only your LAN's DNS knows.

```bash
read -rp 'API server URL: ' server
```

```bash
umask 077
kubeconfig=$(mktemp)
ca=$(mktemp)
kubectl -n portfolio get configmap kube-root-ca.crt -o jsonpath='{.data.ca\.crt}' > "$ca"
kubectl config --kubeconfig="$kubeconfig" set-cluster portfolio --server="$server" --certificate-authority="$ca" --embed-certs=true
```

Ask for a one-year token. It stays in shell variables, so it is not printed and not saved in your shell history:

```bash
request=$(kubectl -n portfolio create token github-deploy --duration=8760h -o json)
kubectl config --kubeconfig="$kubeconfig" set-credentials github-deploy --token="$(printf '%s' "$request" | jq -r .status.token)"
kubectl config --kubeconfig="$kubeconfig" set-context github-deploy --cluster=portfolio --user=github-deploy --namespace=portfolio
kubectl config --kubeconfig="$kubeconfig" use-context github-deploy
printf '%s' "$request" | jq -r .status.expirationTimestamp
unset request
```

The last date printed is when the token expires. The server may grant less or more than a year. The context needs its namespace, because `images.yml` runs `kubectl` without `-n`.

Check the limits. The answers must be `yes`, `no`, `no` (`no` also exits 1). Stop if any differs; three times `no` means that `k8s-admin/` isn't applied:

```bash
kubectl --kubeconfig="$kubeconfig" auth can-i create networkpolicies -n portfolio
kubectl --kubeconfig="$kubeconfig" auth can-i get secrets -n kube-system
kubectl --kubeconfig="$kubeconfig" auth can-i '*' '*'
```

Give it to GitHub, then run the latest deploy on `master` again. Its new attempt must end green, with a `deploy` job that ran after you set the secret. Merge nothing until it does: a re-run puts its own commit live, so an older one undoes newer merges.

With a signed-in `gh`:

```bash
gh secret set KUBECONFIG --env production --repo sam-bush-projects/Portfolio < "$kubeconfig"
run=$(gh run list --repo sam-bush-projects/Portfolio --workflow images.yml --branch master --event push --limit 1 --json databaseId --jq '.[0].databaseId')
gh run rerun "$run" --repo sam-bush-projects/Portfolio
sleep 10
gh run watch "$run" --repo sam-bush-projects/Portfolio --exit-status
```

Without `gh`: print the file with `cat "$kubeconfig"`, paste it into the `KUBECONFIG` secret under Settings → Environments → `production`, then open the newest `Images` run on `master` and choose Re-run all jobs. The output holds the live token, so paste it nowhere else.

Delete the files, also if you stopped part way:

```bash
rm -f "$kubeconfig" "$ca"
```

Write the expiry date in the deploy kubeconfig row of [setup.md](setup.md).

### Revoke the old access

If the list in "Before you apply" showed a token Secret for `github-deploy`, delete it by name with `kubectl -n portfolio delete secret`. The next green deploy then proves that GitHub uses the new token.

A token made with `kubectl create token` can't be revoked on its own. It lasts until it expires, or until the ServiceAccount is deleted, which revokes all of its tokens, the new one too. To do that, run the two commands below, then this whole section again. Deploys fail in between.

```bash
kubectl -n portfolio delete serviceaccount github-deploy
kubectl apply -f k8s-admin/
```

### Renew

Before the expiry date, do "Create the kubeconfig" again.

## Enforce Pod Security

Only once the locked-down pods are live. Try it first; expect no warnings:

```bash
kubectl label --dry-run=server --overwrite namespace portfolio pod-security.kubernetes.io/enforce=restricted
```

Then turn it on:

```bash
kubectl label --overwrite namespace portfolio pod-security.kubernetes.io/enforce=restricted
```

To undo it: `kubectl label namespace portfolio pod-security.kubernetes.io/enforce-`.

While it is on, you can't roll back to a revision from before PR 213. `kubectl rollout undo` reports success, but the cluster refuses the new pods, because they break the rule, and `kubectl rollout status` fails. Undo `enforce` first.

## Check that the CNI enforces NetworkPolicy

This uses a throwaway namespace. Start a web pod and a probe pod; the probe must print `reachable`:

```bash
kubectl create namespace netpol-check
kubectl -n netpol-check run web --image=nginx:alpine --port=80
kubectl -n netpol-check expose pod web --port=80
kubectl -n netpol-check run probe --image=busybox:1.36 --restart=Never --command -- sleep 3600
kubectl -n netpol-check wait --for=condition=Ready pod/web pod/probe --timeout=120s
kubectl -n netpol-check exec probe -- wget -qO /dev/null -T 5 http://web && echo reachable || echo blocked
```

Deny all incoming traffic. DNS still works, so a failure now comes from the policy:

```bash
kubectl apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: deny-ingress
  namespace: netpol-check
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
sleep 10
kubectl -n netpol-check exec probe -- wget -qO /dev/null -T 5 http://web && echo reachable || echo blocked
```

It must print `blocked` after `wget: download timed out`; any other error means the check itself failed. If it prints `reachable`, the CNI ignores NetworkPolicy, and the network policies would protect nothing. Then clean up:

```bash
kubectl delete namespace netpol-check
```
