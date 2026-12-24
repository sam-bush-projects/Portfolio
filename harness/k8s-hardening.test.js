const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const { readText, readYaml, repoRoot } = require("./helpers");

const K8S = "k8s";

/** UID, GID and writable paths per Deployment (the table in Behaviour). */
const PODS = {
  backend: { uid: 1000, gid: 1000, writable: [] },
  cloudflared: { uid: 65532, gid: 65532, writable: [] },
  frontend: {
    uid: 101,
    gid: 101,
    writable: ["/etc/nginx/conf.d", "/run", "/var/cache/nginx"],
  },
  postgres: {
    uid: 70,
    gid: 70,
    writable: ["/tmp", "/var/lib/postgresql/data", "/var/run/postgresql"],
  },
};

/** The smoke-test services and the `user:` each must run as. */
const SERVICES = { db: "70:70", backend: "1000:1000", frontend: "101:101" };

/** Every document of every YAML file under k8s/, kustomization excluded. */
function manifests() {
  return fs
    .readdirSync(path.join(repoRoot, K8S))
    .filter((name) => /\.ya?ml$/.test(name) && !/^kustomization\./.test(name))
    .flatMap((name) =>
      YAML.parseAllDocuments(readText(`${K8S}/${name}`))
        .map((doc) => doc.toJS())
        .filter(Boolean),
    );
}

function writableMounts(container) {
  return (container.volumeMounts ?? []).filter((m) => m.readOnly !== true);
}

function checkPod(name, pod) {
  assert.equal(
    pod.automountServiceAccountToken,
    false,
    `${name}: automountServiceAccountToken`,
  );
  assert.equal(
    pod.securityContext?.runAsNonRoot,
    true,
    `${name}: pod runAsNonRoot`,
  );
  assert.equal(
    pod.securityContext?.seccompProfile?.type,
    "RuntimeDefault",
    `${name}: pod seccompProfile`,
  );
  for (const host of ["hostNetwork", "hostPID", "hostIPC"]) {
    assert.notEqual(pod[host], true, `${name}: ${host}`);
  }
}

function checkContainer(where, pod, container, { uid, gid }) {
  const own = container.securityContext ?? {};
  const shared = pod.securityContext ?? {};
  assert.equal(own.runAsUser ?? shared.runAsUser, uid, `${where}: UID`);
  assert.equal(own.runAsGroup ?? shared.runAsGroup, gid, `${where}: GID`);
  assert.equal(
    own.allowPrivilegeEscalation,
    false,
    `${where}: allowPrivilegeEscalation`,
  );
  assert.equal(
    own.readOnlyRootFilesystem,
    true,
    `${where}: readOnlyRootFilesystem`,
  );
  assert.deepEqual(
    own.capabilities?.drop,
    ["ALL"],
    `${where}: capabilities.drop`,
  );
  assert.deepEqual(
    own.capabilities?.add ?? [],
    [],
    `${where}: capabilities.add`,
  );
  assert.notEqual(own.privileged, true, `${where}: privileged`);
  assert.notEqual(own.runAsNonRoot, false, `${where}: runAsNonRoot override`);
  if (own.seccompProfile) {
    assert.equal(
      own.seccompProfile.type,
      "RuntimeDefault",
      `${where}: seccompProfile override`,
    );
  }
}

describe("k8s-hardening", () => {
  it("AC-1: every Deployment runs non-root with a read-only root, no capabilities and only its listed writable paths", () => {
    const deployments = manifests().filter((m) => m.kind === "Deployment");
    assert.deepEqual(
      deployments.map((d) => d.metadata.name).sort(),
      Object.keys(PODS),
      "Deployments in k8s/",
    );
    for (const deployment of deployments) {
      const { name } = deployment.metadata;
      const expected = PODS[name];
      const pod = deployment.spec.template.spec;
      checkPod(name, pod);

      const main = pod.containers ?? [];
      const init = pod.initContainers ?? [];
      assert.ok(main.length > 0, `${name}: no container`);
      for (const container of [...init, ...main]) {
        checkContainer(`${name}/${container.name}`, pod, container, expected);
      }

      // The running containers have exactly the listed writable paths; an init
      // container may write to no other path.
      assert.deepEqual(
        main
          .flatMap(writableMounts)
          .map((m) => m.mountPath)
          .sort(),
        expected.writable,
        `${name}: writable mounts`,
      );
      for (const mount of init.flatMap(writableMounts)) {
        assert.ok(
          expected.writable.includes(mount.mountPath),
          `${name}: init container writes to ${mount.mountPath}`,
        );
      }
      for (const mount of [...init, ...main].flatMap(writableMounts)) {
        const volume = (pod.volumes ?? []).find((v) => v.name === mount.name);
        assert.ok(
          volume?.emptyDir,
          `${name}: ${mount.mountPath} is not an emptyDir`,
        );
      }

      assert.deepEqual(
        pod.securityContext?.sysctls ?? [],
        name === "frontend"
          ? [{ name: "net.ipv4.ip_unprivileged_port_start", value: "0" }]
          : [],
        `${name}: sysctls`,
      );
      if (name === "postgres") {
        assert.equal(pod.securityContext?.fsGroup, 70, "postgres: fsGroup");
        const pgdata = main
          .flatMap((c) => c.env ?? [])
          .find((e) => e.name === "PGDATA");
        assert.equal(
          pgdata?.value,
          "/var/lib/postgresql/data/pgdata",
          "postgres: PGDATA",
        );
      }
    }
  });

  it("AC-2: compose.smoke.yml runs db, backend and frontend under the same limits", () => {
    const { services } = readYaml("compose.smoke.yml");
    for (const [name, user] of Object.entries(SERVICES)) {
      const service = services?.[name];
      assert.ok(service, `no service ${name}`);
      assert.equal(service.user, user, `${name}: user`);
      assert.equal(service.read_only, true, `${name}: read_only`);
      assert.deepEqual(service.cap_drop, ["ALL"], `${name}: cap_drop`);
      assert.ok(
        (service.security_opt ?? []).some((option) =>
          /^no-new-privileges(:true)?$/.test(option),
        ),
        `${name}: security_opt needs no-new-privileges`,
      );
      assert.deepEqual(service.cap_add ?? [], [], `${name}: cap_add`);
      assert.notEqual(service.privileged, true, `${name}: privileged`);
    }
  });
});
