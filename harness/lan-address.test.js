const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const YAML = require("yaml");
const { readText } = require("./helpers");

function services() {
  return YAML.parseAllDocuments(readText("k8s/frontend.yaml"))
    .map((doc) => doc.toJS())
    .filter((m) => m?.kind === "Service");
}

describe("lan-address", () => {
  it("AC-1: frontend-lan is a MetalLB LoadBalancer on 192.168.86.240; frontend stays ClusterIP", () => {
    const lan = services().find((s) => s.metadata?.name === "frontend-lan");
    assert.ok(lan, "no Service frontend-lan");
    assert.equal(lan.spec?.type, "LoadBalancer");
    for (const prefix of ["metallb.io", "metallb.universe.tf"]) {
      assert.equal(
        lan.metadata?.annotations?.[`${prefix}/loadBalancerIPs`],
        "192.168.86.240",
        `${prefix}/loadBalancerIPs`,
      );
    }
    assert.deepEqual(lan.spec?.selector, { app: "frontend" });
    assert.deepEqual(lan.spec?.ports, [{ port: 80, targetPort: 80 }]);
    const internal = services().find((s) => s.metadata?.name === "frontend");
    assert.ok(internal, "no Service frontend");
    assert.ok(
      [undefined, "ClusterIP"].includes(internal.spec?.type),
      `frontend should stay ClusterIP, got ${internal.spec?.type}`,
    );
  });
});
