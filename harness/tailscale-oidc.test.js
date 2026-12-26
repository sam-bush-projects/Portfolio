const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText, readYaml, section, table } = require("./helpers");

const WORKFLOW = ".github/workflows/images.yml";
const SUBJECT =
  "repo:sam-bush-projects@368335401/Portfolio@156951331:environment:production";

describe("tailscale-oidc", () => {
  it("AC-1: only the deploy job may ask GitHub for a signed token", () => {
    const workflow = readYaml(WORKFLOW);
    assert.deepEqual(workflow.jobs.deploy.permissions, {
      contents: "read",
      "id-token": "write",
    });
    // A string such as `write-all` would grant id-token without naming it.
    for (const [where, permissions] of [
      ["top level", workflow.permissions],
      ["build", workflow.jobs.build.permissions],
    ]) {
      assert.equal(typeof permissions, "object", where);
      assert.equal(permissions["id-token"], undefined, where);
    }
  });

  it("AC-2: the Tailscale step has a literal client ID, its audience and no stored secret", () => {
    const { jobs } = readYaml(WORKFLOW);
    const steps = Object.entries(jobs).flatMap(([job, { steps = [] }]) =>
      steps
        .filter((step) => step.uses?.startsWith("tailscale/github-action@"))
        .map((step) => ({ job, inputs: step.with ?? {} })),
    );
    assert.deepEqual(
      steps.map((step) => step.job),
      ["deploy"],
    );
    const [{ inputs }] = steps;
    const id = inputs["oauth-client-id"];
    assert.equal(typeof id, "string", "oauth-client-id");
    assert.notEqual(id, "");
    assert.doesNotMatch(id, /\$\{\{|[<>\s]/);
    assert.doesNotMatch(id, /placeholder|todo|example|change[-_]?me/i);
    assert.equal(inputs.audience, `api.tailscale.com/${id}`);
    assert.equal(inputs.tags, "tag:ci");
    for (const input of ["oauth-secret", "authkey"])
      assert.ok(!(input in inputs), input);
    assert.doesNotMatch(
      readText(WORKFLOW),
      /TS_OAUTH_CLIENT_ID|TS_OAUTH_SECRET/,
    );
  });

  it("AC-3: the ledger and deploy rules describe the federated identity", () => {
    const ledger = readText("docs/setup.md");
    const rows = table(section(ledger, "Production deploy") ?? "").map((row) =>
      Object.values(row).join(" | "),
    );
    const identity = rows.filter((row) => row.includes(SUBJECT));
    assert.equal(identity.length, 1, "one row with the exact subject");
    for (const part of [
      /`ref`/,
      /refs\/heads\/master/,
      /Auth Keys: Write/,
      /\btag:ci\b/,
    ])
      assert.match(identity[0], part);
    assert.doesNotMatch(ledger, /gh secret set TS_OAUTH_/);

    // One sentence says all of it: which re-run, and where it fails.
    const sentences = readText(".claude/rules/deploy.md").split(
      /(?<=[.!?])\s+|\n{2,}/,
    );
    const parts = [
      /\bre-?run/i,
      /\b(before|older|earlier)\b/i,
      /\blog[ -]?in\b|Join the tailnet/i,
      /\bfail/i,
    ];
    assert.ok(
      sentences.some((sentence) => parts.every((p) => p.test(sentence))),
      "deploy.md: a re-run on an earlier commit fails at the login",
    );
  });
});
