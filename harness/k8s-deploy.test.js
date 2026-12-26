const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const { readText, readYaml, exists, repoRoot } = require("./helpers");

const K8S = "k8s";
const WORKFLOW = ".github/workflows/images.yml";
const TEMPLATE = "nginx/templates/default.conf.template";

/** Every document of every YAML file under k8s/, kustomization excluded. */
function manifests() {
  const dir = path.join(repoRoot, K8S);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name) && !/^kustomization\./.test(name))
    .flatMap((name) =>
      YAML.parseAllDocuments(readText(`${K8S}/${name}`))
        .map((doc) => doc.toJS())
        .filter(Boolean),
    );
}

function find(kind, name) {
  return manifests().find((m) => m.kind === kind && m.metadata?.name === name);
}

function containers(deployment) {
  return deployment?.spec?.template?.spec?.containers ?? [];
}

function env(container) {
  return Object.fromEntries((container?.env ?? []).map((e) => [e.name, e]));
}

/** Body of `location <path> { … }`, up to the `}` that starts a line (so `${VAR}` is kept). */
function nginxLocation(conf, location) {
  const escaped = location.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const match = new RegExp(
    `location\\s+${escaped}\\s*\\{([\\s\\S]*?)\\n\\s*\\}`,
  ).exec(conf);
  return match?.[1] ?? null;
}

function deployJob() {
  return readYaml(WORKFLOW).jobs?.deploy;
}

function steps(job) {
  return job?.steps ?? [];
}

describe("k8s-deploy", () => {
  it("AC-1: the kustomization targets portfolio, lists its six files and generates postgres-init", () => {
    assert.ok(exists(`${K8S}/kustomization.yaml`), "no k8s/kustomization.yaml");
    const kustomization = readYaml(`${K8S}/kustomization.yaml`);
    assert.equal(kustomization.namespace, "portfolio");
    assert.deepEqual([...(kustomization.resources ?? [])].sort(), [
      "backend.yaml",
      "cloudflared.yaml",
      "frontend.yaml",
      "ingress.yaml",
      "networkpolicy.yaml",
      "postgres.yaml",
    ]);
    assert.equal(
      manifests().some((m) => m.kind === "Namespace"),
      false,
      "k8s/ must not create the Namespace",
    );
    const init = (kustomization.configMapGenerator ?? []).find(
      (g) => g.name === "postgres-init",
    );
    assert.ok(init, "no postgres-init configMapGenerator");
    const files = (init.files ?? []).join("\n");
    assert.match(files, /backend\/db\/schema\.sql/);
    assert.match(files, /backend\/db\/seed\.sql/);
  });

  it("AC-2: Deployments, replicas, images, probes and Services", () => {
    // The deploy job pins the commit SHA by these names; a mismatch would
    // silently leave the manifests on :latest.
    const { FRONT_IMAGE, BACK_IMAGE } = readYaml(WORKFLOW).env ?? {};
    assert.equal(FRONT_IMAGE, "ghcr.io/sam-bush-projects/portfolio");
    assert.equal(BACK_IMAGE, "ghcr.io/sam-bush-projects/portfolio-backend");
    for (const [name, image, replicas] of [
      ["backend", "ghcr.io/sam-bush-projects/portfolio-backend", 2],
      ["frontend", "ghcr.io/sam-bush-projects/portfolio", 2],
      ["postgres", "postgres:16-alpine", 1],
    ]) {
      const deployment = find("Deployment", name);
      assert.ok(deployment, `no Deployment ${name}`);
      assert.equal(deployment.spec?.replicas, replicas, `${name} replicas`);
      const [container] = containers(deployment);
      assert.ok(container, `${name} has no container`);
      assert.ok(
        container.image === image || container.image?.startsWith(`${image}:`),
        `${name} image should be ${image}, got ${container.image}`,
      );
      assert.ok(container.readinessProbe, `${name} has no readinessProbe`);
    }
    const pod = find("Deployment", "postgres").spec.template.spec;
    const volumes = Object.fromEntries(
      (pod.volumes ?? []).map((v) => [v.name, v]),
    );
    const mounts = pod.containers[0].volumeMounts ?? [];
    const initMount = mounts.find(
      (m) => m.mountPath === "/docker-entrypoint-initdb.d",
    );
    assert.ok(initMount, "postgres-init is not mounted at initdb.d");
    assert.equal(volumes[initMount.name]?.configMap?.name, "postgres-init");
    const dataMount = mounts.find(
      (m) => m.mountPath === "/var/lib/postgresql/data",
    );
    assert.ok(dataMount, "no data volume mount");
    assert.ok(volumes[dataMount.name]?.emptyDir, "data volume is not emptyDir");
    for (const [name, port] of [
      ["postgres", 5432],
      ["backend", 8080],
      ["frontend", 80],
    ]) {
      const service = find("Service", name);
      assert.ok(service, `no Service ${name}`);
      assert.ok(
        (service.spec?.ports ?? []).some((p) => p.port === port),
        `Service ${name} should expose ${port}`,
      );
    }
  });

  it("AC-3: passwords come only from the postgres-auth Secret; the frontend names the backend in full", () => {
    const deployments = manifests().filter((m) => m.kind === "Deployment");
    assert.ok(deployments.length >= 3, "expected three Deployments");
    for (const deployment of deployments) {
      for (const container of containers(deployment)) {
        for (const entry of container.env ?? []) {
          if (!/PASSWORD/i.test(entry.name)) continue;
          assert.equal(
            entry.value,
            undefined,
            `${entry.name} must not hold a literal value`,
          );
          assert.deepEqual(entry.valueFrom?.secretKeyRef, {
            name: "postgres-auth",
            key: "password",
          });
        }
      }
    }
    const backendEnv = env(containers(find("Deployment", "backend"))[0]);
    assert.ok(backendEnv.DATABASEPASSWORD, "backend needs DATABASEPASSWORD");
    assert.equal(backendEnv.DATABASEHOST?.value, "postgres");
    const frontendEnv = env(containers(find("Deployment", "frontend"))[0]);
    assert.equal(
      frontendEnv.BACKEND_HOST?.value,
      "backend.portfolio.svc.cluster.local:8080",
    );
  });

  it("AC-5: the nginx template takes its resolver and backend from the environment", () => {
    assert.ok(exists(TEMPLATE), `no ${TEMPLATE}`);
    const conf = readText(TEMPLATE);
    const root = nginxLocation(conf, "/");
    assert.ok(root, "expected a `location /` block");
    assert.match(root, /try_files\s+\$uri\s+\$uri\/\s+\/index\.html\s*;/);
    const api = nginxLocation(conf, "/api/");
    assert.ok(api, "expected a `location /api/` block");
    assert.match(api, /resolver\s+\$\{NGINX_LOCAL_RESOLVERS\}[^;]*;/);
    assert.match(api, /set\s+\$backend\s+\$\{BACKEND_HOST\};/);
    assert.match(api, /rewrite\s+\^\/api\/\(\.\*\)\$\s+\/\$1\s+break;/);
    assert.match(api, /proxy_pass\s+http:\/\/\$backend;/);
    assert.equal(
      exists("nginx/default.conf"),
      false,
      "remove nginx/default.conf",
    );
    const dockerfile = readText("Dockerfile.front");
    const final = dockerfile.split(/^FROM\s/m).at(-1);
    assert.match(
      final,
      /^COPY\s+\.?\/?nginx\/templates\/default\.conf\.template\s+\/etc\/nginx\/templates\/default\.conf\.template$/m,
    );
    assert.match(final, /^ENV\s+NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1$/m);
    assert.match(final, /^ENV\s+BACKEND_HOST=backend:8080$/m);
  });

  it("AC-7: deploy joins Tailscale (routes accepted by the action), applies k8s/, waits for rollouts and removes the kubeconfig", () => {
    const job = deployJob();
    assert.ok(job, "no deploy job");
    const environment =
      typeof job.environment === "string"
        ? job.environment
        : job.environment?.name;
    assert.equal(environment, "production");
    assert.equal(job["timeout-minutes"], 10);
    assert.equal(job.needs, "build");
    const ts = steps(job).find((s) =>
      /^tailscale\/github-action@/.test(s.uses ?? ""),
    );
    assert.ok(ts, "no tailscale/github-action step");
    assert.equal(ts.with?.tags, "tag:ci");
    assert.doesNotMatch(String(ts.with?.args ?? ""), /--accept-routes/);
    const script = steps(job)
      .map((s) => s.run ?? "")
      .join("\n");
    assert.match(script, /kubectl apply -k/);
    for (const name of ["postgres", "backend", "frontend"]) {
      assert.match(
        script,
        new RegExp(
          `kubectl[^\\n]*rollout status[^\\n]*deployment/${name}[^\\n]*--timeout=180s`,
        ),
        `rollout status for ${name} with --timeout=180s`,
      );
    }
    const cleanup = steps(job).find(
      (s) =>
        /always\(\)/.test(String(s.if ?? "")) &&
        /rm -f[^\n]*kubeconfig/.test(s.run ?? ""),
    );
    assert.ok(
      cleanup,
      "expected an if: always() step that removes the kubeconfig",
    );
  });

  it("AC-8: deploy has no SSH, Compose, inline secrets or old deploy settings", () => {
    const job = deployJob();
    assert.ok(job, "no deploy job");
    for (const step of steps(job)) {
      const run = step.run ?? "";
      assert.doesNotMatch(run, /\bssh\b|\bscp\b|docker compose/);
      assert.doesNotMatch(run, /\$\{\{\s*secrets\./);
    }
    const text = JSON.stringify(job);
    for (const name of [
      "DEPLOY_HOST",
      "DEPLOY_USER",
      "DEPLOY_SSH_KEY",
      "DEPLOY_KNOWN_HOSTS",
      "DB_ENV",
      "DEPLOY_PATH",
    ]) {
      assert.equal(text.includes(name), false, `deploy still names ${name}`);
    }
  });
});
