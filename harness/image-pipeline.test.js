const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readYaml, exists, repoRoot } = require("./helpers");

const WORKFLOW = ".github/workflows/images.yml";

/** True when an `if:` expression requires a push to master. */
function requiresMasterPush(condition) {
  const text = String(condition ?? "");
  return (
    /github\.event_name\s*==\s*'push'/.test(text) &&
    /github\.ref\s*==\s*'refs\/heads\/master'/.test(text)
  );
}

function steps(job) {
  return job?.steps ?? [];
}

describe("image-pipeline", () => {
  const workflow = () => readYaml(WORKFLOW);
  const build = () => workflow().jobs?.build;
  const deploy = () => workflow().jobs?.deploy;

  it("AC-1: images.yml triggers, permissions and job timeouts", () => {
    const wf = workflow();
    assert.deepEqual(wf.on?.pull_request?.branches, ["master"]);
    assert.deepEqual(wf.on?.push?.branches, ["master"]);
    assert.deepEqual(wf.permissions, { contents: "read" });
    assert.equal(build()?.["timeout-minutes"], 20);
    assert.equal(deploy()?.["timeout-minutes"], 10);
    assert.equal(deploy()?.needs, "build");
  });

  it("AC-13: a PR run never shares a concurrency group with a deploy", () => {
    const { group, "cancel-in-progress": cancel } = workflow().concurrency;
    // After a merge, a late PR run has github.ref refs/heads/master too.
    const groupFor = (event) =>
      group
        .replace("${{ github.event_name }}", event)
        .replace("${{ github.ref }}", "refs/heads/master");
    assert.equal(groupFor("push"), "images-push-refs/heads/master");
    assert.notEqual(groupFor("pull_request"), groupFor("push"));
    assert.equal(cancel, "${{ github.event_name == 'pull_request' }}");
  });

  it("AC-2: build has one build-push step per Dockerfile, root context, no push", () => {
    const builds = steps(build()).filter((s) =>
      /^docker\/build-push-action@/.test(s.uses ?? ""),
    );
    assert.equal(builds.length, 2);
    const files = builds.map((s) => s.with?.file).sort();
    assert.deepEqual(files, ["Dockerfile.front", "backend/Dockerfile.back"]);
    for (const s of builds) {
      assert.equal(s.with?.context, ".");
      assert.equal(s.with?.push, false);
    }
  });

  it("AC-3: GHCR login, docker push and deploy only run for a push to master", () => {
    const all = steps(build());
    const login = all.filter((s) =>
      /^docker\/login-action@/.test(s.uses ?? ""),
    );
    const pushes = all.filter((s) => /\bdocker push\b/.test(s.run ?? ""));
    assert.equal(login.length, 1, "expected one docker/login-action step");
    assert.ok(pushes.length >= 1, "expected a docker push step");
    for (const s of [...login, ...pushes]) {
      assert.ok(
        requiresMasterPush(s.if),
        `step "${s.name}" must require a push to master`,
      );
    }
    assert.ok(requiresMasterPush(deploy()?.if), "deploy job must be gated");
  });

  it("AC-4: the smoke test runs before any push and checks /, /blog and /api/blog", () => {
    const all = steps(build());
    const smoke = all.findIndex((s) =>
      /docker compose -f compose\.smoke\.yml up/.test(s.run ?? ""),
    );
    const firstPush = all.findIndex(
      (s) =>
        /\bdocker push\b/.test(s.run ?? "") ||
        /^docker\/login-action@/.test(s.uses ?? ""),
    );
    assert.ok(smoke !== -1, "no compose.smoke.yml up step");
    assert.ok(smoke < firstPush, "smoke test must run before login and push");
    const script = all.map((s) => s.run ?? "").join("\n");
    for (const urlPath of ["/", "/blog", "/api/blog"]) {
      assert.ok(
        script.includes(`localhost:8081${urlPath}`),
        `smoke test should curl localhost:8081${urlPath}`,
      );
    }
  });

  it("AC-6: no run script interpolates secrets directly", () => {
    for (const [name, job] of Object.entries(workflow().jobs ?? {})) {
      for (const s of steps(job)) {
        assert.doesNotMatch(
          s.run ?? "",
          /\$\{\{\s*secrets\./,
          `${name}/${s.name}: read secrets from env, not inline`,
        );
      }
    }
  });

  it("AC-7: compose.smoke.yml has db, backend and frontend with the pinned tags", () => {
    const services = readYaml("compose.smoke.yml").services ?? {};
    assert.deepEqual(Object.keys(services).sort(), [
      "backend",
      "db",
      "frontend",
    ]);
    assert.equal(
      services.backend.image,
      "ghcr.io/sam-bush-projects/portfolio-backend:${IMAGE_TAG:-latest}",
    );
    assert.equal(
      services.frontend.image,
      "ghcr.io/sam-bush-projects/portfolio:${IMAGE_TAG:-latest}",
    );
    const volumes = (services.db.volumes ?? []).map(String);
    assert.ok(
      volumes.some((v) => v.includes("backend/db/schema.sql")),
      "db should mount backend/db/schema.sql",
    );
  });

  it("AC-8: docker-compose.yml takes the image tag from IMAGE_TAG", () => {
    const services = readYaml("docker-compose.yml").services ?? {};
    assert.equal(
      services.frontend?.image,
      "ghcr.io/sam-bush-projects/portfolio:${IMAGE_TAG:-latest}",
    );
    assert.equal(
      services.backend?.image,
      "ghcr.io/sam-bush-projects/portfolio-backend:${IMAGE_TAG:-latest}",
    );
    assert.deepEqual(services.backend?.env_file, ["./backend/.env"]);
  });

  it("AC-9: Jenkins is gone: no Jenkinsfile, no Dockerfile.agent, no references outside docs/", () => {
    assert.equal(exists("Jenkinsfile"), false);
    assert.equal(exists("Dockerfile.agent"), false);
    const result = spawnSync(
      "git",
      ["grep", "-l", "Jenkinsfile", "--", ".", ":!docs/", ":!harness/"],
      { cwd: repoRoot, encoding: "utf8" },
    );
    assert.equal(result.stdout.trim(), "", "files still name Jenkinsfile");
  });
});
