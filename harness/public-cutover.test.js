const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const YAML = require("yaml");
const { readText, readYaml, exists } = require("./helpers");

function docs(file) {
  return YAML.parseAllDocuments(readText(file))
    .map((doc) => doc.toJS())
    .filter(Boolean);
}

function deployJob() {
  return readYaml(".github/workflows/images.yml").jobs?.deploy ?? {};
}

describe("public-cutover", () => {
  it("AC-1: cloudflared runs the tunnel from the cloudflared-token Secret", () => {
    assert.ok(exists("k8s/cloudflared.yaml"), "no k8s/cloudflared.yaml");
    const deployment = docs("k8s/cloudflared.yaml").find(
      (m) => m.kind === "Deployment" && m.metadata?.name === "cloudflared",
    );
    assert.ok(deployment, "no Deployment cloudflared");
    assert.equal(deployment.spec?.replicas, 2);
    const [container] = deployment.spec?.template?.spec?.containers ?? [];
    assert.ok(container, "cloudflared has no container");
    assert.equal(container.image, "cloudflare/cloudflared:2026.12.2");
    assert.deepEqual(container.args, [
      "tunnel",
      "--no-autoupdate",
      "--metrics",
      "0.0.0.0:2000",
      "run",
    ]);
    const token = (container.env ?? []).find((e) => e.name === "TUNNEL_TOKEN");
    assert.ok(token, "no TUNNEL_TOKEN env");
    assert.equal(token.value, undefined, "TUNNEL_TOKEN must not be inline");
    assert.deepEqual(token.valueFrom?.secretKeyRef, {
      name: "cloudflared-token",
      key: "token",
    });
    assert.equal(container.readinessProbe?.httpGet?.path, "/ready");
    assert.equal(container.readinessProbe?.httpGet?.port, 2000);
    assert.ok(container.resources?.limits?.memory, "no memory limit");
  });

  it("AC-2: Ingress portfolio sends both hostnames to frontend:80 through traefik", () => {
    assert.ok(exists("k8s/ingress.yaml"), "no k8s/ingress.yaml");
    const ingress = docs("k8s/ingress.yaml").find(
      (m) => m.kind === "Ingress" && m.metadata?.name === "portfolio",
    );
    assert.ok(ingress, "no Ingress portfolio");
    assert.equal(ingress.spec?.ingressClassName, "traefik");
    assert.equal(ingress.spec?.tls, undefined, "no tls section expected");
    const rules = ingress.spec?.rules ?? [];
    assert.deepEqual(rules.map((r) => r.host).sort(), [
      "samuelbush.me",
      "www.samuelbush.me",
    ]);
    for (const rule of rules) {
      const paths = rule.http?.paths ?? [];
      assert.equal(paths.length, 1, `${rule.host} should have one path`);
      assert.equal(paths[0].path, "/");
      assert.equal(paths[0].pathType, "Prefix");
      assert.deepEqual(paths[0].backend?.service, {
        name: "frontend",
        port: { number: 80 },
      });
    }
  });

  it("AC-3: the kustomization lists the six manifest files", () => {
    const kustomization = readYaml("k8s/kustomization.yaml");
    assert.deepEqual([...(kustomization.resources ?? [])].sort(), [
      "backend.yaml",
      "cloudflared.yaml",
      "frontend.yaml",
      "ingress.yaml",
      "networkpolicy.yaml",
      "postgres.yaml",
    ]);
  });

  it("AC-4: the deploy job applies cloudflared-token before the manifests and waits for cloudflared", () => {
    const steps = deployJob().steps ?? [];
    const applyIndex = steps.findIndex((s) =>
      /kubectl apply -k/.test(s.run ?? ""),
    );
    assert.ok(applyIndex >= 0, "no kubectl apply -k step");
    const tokenIndex = steps.findIndex((s) =>
      /cloudflared-token/.test(s.run ?? ""),
    );
    assert.ok(tokenIndex >= 0, "no step creates cloudflared-token");
    assert.ok(tokenIndex < applyIndex, "token step must run before apply");
    const step = steps[tokenIndex];
    assert.ok(
      Object.values(step.env ?? {}).includes(
        "${{ secrets.CLOUDFLARE_TUNNEL_TOKEN }}",
      ),
      "token must come from secrets.CLOUDFLARE_TUNNEL_TOKEN through env",
    );
    assert.doesNotMatch(
      step.run,
      /secrets\.CLOUDFLARE_TUNNEL_TOKEN/,
      "the secret must not be expanded inside run",
    );
    assert.match(step.run, /CLOUDFLARE_TUNNEL_TOKEN is not set/);
    assert.match(
      step.run,
      /--dry-run=client -o yaml \| kubectl apply -f -/,
      "the Secret must be applied so a new token replaces the old one",
    );
    const waits = steps.map((s) => s.run ?? "").join("\n");
    assert.match(
      waits,
      /kubectl rollout status deployment\/cloudflared --timeout=180s/,
    );
  });
});
