const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const YAML = require("yaml");
const { readText, readYaml, repoRoot } = require("./helpers");

const K8S = "k8s";
const ADMIN = "k8s-admin";
const GUIDE = "docs/cluster-access.md";

/** `group/resource[resourceName]:verb`, one per grant in Behaviour. */
const DEPLOY_GRANTS = [
  ...grants(
    [
      "apps/deployments",
      "core/services",
      "core/configmaps",
      "networking.k8s.io/ingresses",
      "networking.k8s.io/networkpolicies",
    ],
    ["get", "list", "watch", "create", "patch"],
  ),
  ...grants(["core/secrets"], ["create"]),
  ...grants(
    ["core/secrets[postgres-auth]", "core/secrets[cloudflared-token]"],
    ["get", "patch"],
  ),
  ...grants(["core/pods"], ["get", "list", "watch"]),
  ...grants(["core/pods/portforward"], ["create"]),
].sort();

/** Text that would put a credential or an address in a public repo. */
const SECRET_SHAPES = {
  "an IPv4 address": /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
  "a token": /eyJ[A-Za-z0-9_-]+/,
  "a PEM block": /-----BEGIN/,
  "a base64 PEM block": /LS0tLS1CRUdJTi/,
};

function grants(resources, verbs) {
  return resources.flatMap((resource) =>
    verbs.map((verb) => `${resource}:${verb}`),
  );
}

/** Every grant of a Role's rules, in the form of DEPLOY_GRANTS. */
function flattenRules(rules) {
  return rules.flatMap((rule) =>
    (rule.apiGroups ?? []).flatMap((group) =>
      (rule.resources ?? []).flatMap((resource) => {
        const base = `${group || "core"}/${resource}`;
        const targets = rule.resourceNames?.length
          ? rule.resourceNames.map((name) => `${base}[${name}]`)
          : [base];
        return grants(targets, rule.verbs ?? []);
      }),
    ),
  );
}

function filesUnder(folder) {
  return fs
    .readdirSync(path.join(repoRoot, folder), {
      recursive: true,
      withFileTypes: true,
    })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(repoRoot, path.join(entry.parentPath, entry.name)),
    );
}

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

/** Every document of every YAML file in a folder, kustomization excluded. */
function manifests(folder = K8S) {
  return fs
    .readdirSync(path.join(repoRoot, folder))
    .filter((name) => /\.ya?ml$/.test(name) && !/^kustomization\./.test(name))
    .flatMap((name) =>
      YAML.parseAllDocuments(readText(`${folder}/${name}`))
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

  it("AC-5: k8s-admin/ holds the github-deploy identity with exactly the listed rules, and CI never applies it", () => {
    assert.ok(fs.existsSync(path.join(repoRoot, ADMIN)), `no ${ADMIN}/ folder`);
    const objects = manifests(ADMIN);
    const only = (kind) => {
      const found = objects.filter((o) => o.kind === kind);
      assert.equal(found.length, 1, `${ADMIN}/: number of ${kind} objects`);
      return found[0];
    };

    const namespace = only("Namespace");
    assert.equal(namespace.metadata.name, "portfolio", "Namespace name");
    const labels = namespace.metadata.labels ?? {};
    for (const mode of ["warn", "audit"]) {
      assert.equal(
        labels[`pod-security.kubernetes.io/${mode}`],
        "restricted",
        `Namespace: pod-security ${mode}`,
      );
    }
    assert.equal(
      labels["pod-security.kubernetes.io/enforce"],
      undefined,
      "Namespace: enforce is a human's step, not in the manifest",
    );

    const account = only("ServiceAccount");
    const role = only("Role");
    const binding = only("RoleBinding");
    for (const object of [account, role, binding]) {
      assert.equal(object.metadata.name, "github-deploy", object.kind);
      assert.equal(object.metadata.namespace, "portfolio", object.kind);
    }
    assert.deepEqual(
      binding.roleRef,
      {
        apiGroup: "rbac.authorization.k8s.io",
        kind: "Role",
        name: "github-deploy",
      },
      "RoleBinding: roleRef",
    );
    assert.equal(binding.subjects?.length, 1, "RoleBinding: subjects");
    const [subject] = binding.subjects;
    assert.equal(subject.kind, "ServiceAccount", "RoleBinding: subject kind");
    assert.equal(subject.name, "github-deploy", "RoleBinding: subject name");
    assert.equal(
      subject.namespace,
      "portfolio",
      "RoleBinding: subject namespace",
    );

    for (const rule of role.rules) {
      const text = JSON.stringify(rule);
      assert.ok(!text.includes("*"), `wildcard in rule ${text}`);
      for (const verb of ["delete", "deletecollection"]) {
        assert.ok(!rule.verbs.includes(verb), `${verb} in rule ${text}`);
      }
      assert.equal(rule.nonResourceURLs, undefined, `nonResourceURLs: ${text}`);
    }
    assert.deepEqual(
      [...new Set(flattenRules(role.rules))].sort(),
      DEPLOY_GRANTS,
      "Role github-deploy: rules",
    );
    assert.equal(role.aggregationRule, undefined, "Role: aggregationRule");

    for (const object of objects) {
      assert.ok(
        !["ClusterRole", "ClusterRoleBinding"].includes(object.kind),
        `${object.kind} in ${ADMIN}/`,
      );
      if (object.kind === "Secret") {
        assert.equal(object.data, undefined, "Secret holds data");
        assert.equal(object.stringData, undefined, "Secret holds stringData");
      }
    }

    for (const file of [
      `${K8S}/kustomization.yaml`,
      ...filesUnder(".github/workflows"),
    ]) {
      assert.ok(!readText(file).includes(ADMIN), `${file} mentions ${ADMIN}`);
    }
  });

  it("AC-6: docs/cluster-access.md has the four commands and holds no token, certificate or IP address", () => {
    assert.ok(fs.existsSync(path.join(repoRoot, GUIDE)), `no ${GUIDE}`);
    // Join lines continued with a backslash, so a command is one line.
    const guide = readText(GUIDE).replace(/\\\r?\n\s*/g, "");
    const commands = {
      "apply k8s-admin/": /kubectl apply -f k8s-admin\//,
      "create a one-year token":
        /kubectl -n portfolio create token github-deploy\b[^\n]*--duration[= ]8760h\b/,
      "set the kubeconfig context's namespace":
        /set-context\b[^\n]*--namespace[= ]portfolio\b|\bcontext:\s*\n(?:[ \t]+\S[^\n]*\n)*?[ \t]+namespace: portfolio\b/,
      "enforce restricted":
        /kubectl label\b[^\n]*\bportfolio\b[^\n]*pod-security\.kubernetes\.io\/enforce=restricted\b/,
      "a NetworkPolicy to test the CNI with": /\bkind: NetworkPolicy\b/,
      "apply that policy":
        /kubectl\b[^\n]*\bapply\b[^\n]*\s-f\s+(?!k8s-admin)\S/,
      "probe the connection":
        /kubectl\b[^\n]*\b(?:exec|run)\b[^\n]*\b(?:nc|wget|curl)\b/,
    };
    for (const [what, pattern] of Object.entries(commands)) {
      assert.match(guide, pattern, `${GUIDE}: no command to ${what}`);
    }

    assert.ok(fs.existsSync(path.join(repoRoot, ADMIN)), `no ${ADMIN}/ folder`);
    for (const file of [GUIDE, ...filesUnder(ADMIN)]) {
      const text = readText(file);
      for (const [what, pattern] of Object.entries(SECRET_SHAPES)) {
        assert.ok(!pattern.test(text), `${file} holds ${what}`);
      }
      const ipv6 = (text.match(/[0-9A-Fa-f]*:[0-9A-Fa-f:]+/g) ?? []).filter(
        (word) => net.isIPv6(word),
      );
      assert.deepEqual(ipv6, [], `${file} holds an IPv6 address`);
    }
  });
});
