---
status: implemented
phase: feature
packages: [root]
---

# Tailscale login without a stored secret

## Problem

The `deploy` job logs in to Tailscale with a client secret saved in GitHub, `TS_OAUTH_SECRET`. On 2026-12-25 (UTC) a wrong value was saved in the `production` environment twice. It replaced the working repository secret each time, and no merge went live until it was deleted ([setup-check](setup-check.md), Results). GitHub never shows a saved value and `npm run setup:check` reads only names, so the mistake shows up only as a failed deploy. The secret is also set for the whole repository, so a workflow on any branch can read it.

## Scope

In:

- the `deploy` job in `images.yml` logs in with Tailscale's workload identity federation: GitHub signs a short-lived token for each run, and Tailscale checks it against a rule;
- one human step in Tailscale to create that rule, and one to remove the old secrets and client;
- the ledger (`docs/setup.md`), `.claude/rules/deploy.md` and the older specs that describe the login.

Out:

- `KUBECONFIG` and `CLOUDFLARE_TUNNEL_TOKEN` stay `production` secrets. Replacing them is a separate spec, if ever.
- job-alerts' own Tailscale login: its repository's `auto-deploy` spec. It needs its own identity, never this one.
- The Tailscale grant for `tag:ci` and the subnet router don't change.

## Behaviour

### Workflow

In `.github/workflows/images.yml`, only the `deploy` job changes:

```yaml
permissions:
  contents: read
  id-token: write # GitHub signs the token that Tailscale checks
```

```yaml
- name: Join the tailnet
  uses: tailscale/github-action@v4
  with:
    oauth-client-id: <client ID>
    audience: api.tailscale.com/<client ID>
    tags: tag:ci
```

The client ID and audience are written in the file. Tailscale documents that neither is a secret: a login also needs a token that GitHub signs for this repository. With nothing saved in GitHub, no setting can replace the right value with a wrong one. A change to either is a reviewed PR.

The action's default Tailscale version (1.104.4) is above the 1.90.1 that this login needs.

### Human setup, before the merge

In Tailscale's [Trust credentials](https://console.tailscale.com/admin/settings/trust-credentials): **Credential** → **OpenID Connect**, then:

| Field        | Value                                                                         |
| ------------ | ----------------------------------------------------------------------------- |
| Issuer       | GitHub Actions                                                                |
| Subject      | `repo:sam-bush-projects@368335401/Portfolio@156951331:environment:production` |
| Custom claim | `ref` = `refs/heads/master`                                                   |
| Scope        | **Auth Keys: Write** only, with the tag `tag:ci`                              |

The subject is GitHub's format with the owner and repository IDs. GitHub uses it for repositories moved after 2026-07-15, and this one moved to `sam-bush-projects` in December 2026. The `ref` claim refuses a run on any other branch. Neither value has a `*`, so no other repository can match.

Tailscale then shows the client ID and audience. The human gives both to the agent for the PR.

### Changing over

1. The old secrets and OAuth client stay until the first deploy with the new login is green. Until then, reverting the PR brings the old login back.
2. If that deploy fails at **Join the tailnet** because the subject doesn't match, the human changes the subject in Tailscale to `repo:sam-bush-projects/Portfolio:environment:production` (GitHub's older format) and re-runs the failed job. The site stays up on the previous version meanwhile.
3. After a green deploy, the human deletes the old secrets from both places and revokes the old OAuth client.

After step 3, re-running `Images` on a commit from before this change fails at the login, because a re-run uses that commit's workflow. To roll back past this change, revert on `master` or use `kubectl rollout undo`.

### Docs and existing tests

- `docs/setup.md`: the two `TS_OAUTH_*` rows and the paragraph about `TS_OAUTH_SECRET` go; the grant row no longer mentions an OAuth client; a new row covers the federated identity and one covers removing the old login.
- `.claude/rules/deploy.md`: the login, and which commits a re-run can roll back to.
- `k8s-deploy.md` and `image-pipeline.md`: a dated decision pointing here. No criterion changes.
- `harness/setup-check.test.js` and its fixture use the `TS_OAUTH_*` names as examples of secrets `images.yml` reads. They switch to `KUBECONFIG` and `CLOUDFLARE_TUNNEL_TOKEN`; what they prove doesn't change.

## Acceptance criteria

- **AC-1:** Given `images.yml`, when the harness test parses it, then the `deploy` job's permissions are exactly `contents: read` and `id-token: write`, and neither the top level nor the `build` job has `id-token`. Proof: `harness/tailscale-oidc.test.js`
- **AC-2:** Given `images.yml`, when the harness test parses it, then the `tailscale/github-action` step has a literal `oauth-client-id`, an `audience` equal to `api.tailscale.com/` plus that same ID, `tags: tag:ci`, and no `oauth-secret` or `authkey`; and the file never names `TS_OAUTH_CLIENT_ID` or `TS_OAUTH_SECRET`. Proof: `harness/tailscale-oidc.test.js`
- **AC-3:** Given the docs, when the harness test reads them, then `docs/setup.md` has a row for the federated identity with the exact subject, the `ref` claim, the scope and the tag, and no `gh secret set TS_OAUTH_` command; and `.claude/rules/deploy.md` says that a re-run on a commit from before this change fails at the login. Proof: `harness/tailscale-oidc.test.js`
- **AC-4:** Given the human setup is done and the PR is merged, when `Images` runs on `master`, then **Join the tailnet** succeeds and `deploy` is green with `ok: /` and `ok: /api/blog`. Live procedure, after merge.
- **AC-5:** Given AC-4 passed, when the human has deleted the old secrets and revoked the old OAuth client, then `gh secret list --repo sam-bush-projects/Portfolio` and the same with `--env production` name no `TS_OAUTH_*` secret, and the next `deploy` on `master` is green. Live procedure, after merge.

## Slices

| #   | ACs                          | What ships                                                                                                 | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the `deploy` job logs in to Tailscale with GitHub's signed token, and the docs match it. | 180             |

One slice: the workflow and the ledger have to change together, and the live procedures need no code.

## Open questions

- Keep the client ID and audience in the workflow, or in GitHub's settings as Tailscale's example does? Default: in the workflow. A value saved in the wrong place is what broke the deploys. They are public there, which Tailscale's docs allow.
- When should the old secrets and client go? Default: right after the first green deploy. The cost is that older runs can no longer be re-run to roll back.
- Limit the login to `master` in Tailscale as well as in the workflow? Default: yes, with the `ref` claim. It holds even if someone edits the workflow on another branch.

## Decisions

- 2026-12-25: Draft a spec for a login with no stored secret, instead of keeping the current one. By the repo owner (Sam).
- 2026-12-25: Spec approved as drafted, with the default answers to the open questions. By the repo owner (Sam, in the Tailscale login thread).

## Dependencies

- [k8s-deploy](k8s-deploy.md): the `deploy` job this changes.
- [setup-check](setup-check.md): the ledger, and the check that reads secret names from `images.yml`.
- The human setup above, before the PR can merge.

## Results

Live-procedure results, recorded after merge.

- **AC-4** (2026-12-26, `master` at `3652d047`, PR 257, `Images` run 51887188837): pass. **Join the tailnet** succeeded with the client ID and audience and no stored secret, on the subject with the owner and repository IDs. All four Deployments rolled out, and `deploy` logged `ok: /` and `ok: /api/blog`.
- **AC-5** (2026-12-26, `master` at `d9a9a5de`, `Images` run 51896392279 attempt 2): pass. Sam reported the two `TS_OAUTH_*` secrets deleted and the old OAuth client revoked. The `deploy` job, re-run after that, was green with `ok: /` and `ok: /api/blog`. The secret lists were not read again from the agent's session, which can't see them.
