// The matching repository for harness/setup-check.test.js, and changes to it.
const master = require("../../../.github/rulesets/master.json");

const [REPO, LIST] = ["repos/o/r", "repos/o/r/rulesets"];
const ONE = `${LIST}/1`;
const CODEQL = `${REPO}/code-scanning/default-setup`;
const WORKFLOWS = `${REPO}/actions/workflows`;
const SECRETS = `${REPO}/environments/production/secrets`;
const REPO_SECRETS = `${REPO}/actions/secrets`;

// The workflow names on GitHub differ from the file names.
const workflows = Object.entries({
  check: "Lint and unit",
  integration: "Postgres tier",
  e2e: "Browser tier",
  images: "Build and deploy",
  retro: "Monthly summary",
  "ai-review": "Review bot",
}).map(([file, name]) => ({
  name,
  path: `.github/workflows/${file}.yml`,
  state: file === "ai-review" ? "disabled_manually" : "active",
}));
// The `production` secrets .github/workflows/images.yml reads.
const secrets = [
  "TS_OAUTH_CLIENT_ID",
  "TS_OAUTH_SECRET",
  "KUBECONFIG",
  "CLOUDFLARE_TUNNEL_TOKEN",
].map((name) => ({ name }));

// A repository that matches, with what GitHub adds: other list order, extra
// parameters and a merge_queue rule.
function matching() {
  const ruleset = { ...structuredClone(master), id: 1 };
  ruleset.rules.reverse();
  rule(ruleset, "pull_request").allowed_merge_methods.reverse();
  Object.assign(rule(ruleset, "pull_request"), {
    required_reviewers: [],
    dismissal_restriction: { enabled: false, allowed_actors: [] },
    require_extra_approval_for_unattributed_changes: true,
  });
  rule(ruleset, "required_status_checks").required_status_checks.reverse();
  ruleset.rules.push({
    type: "merge_queue",
    parameters: { merge_method: "SQUASH", max_entries_to_build: 5 },
  });
  const enabled = { status: "enabled" };
  return {
    [REPO]: {
      default_branch: "trunk",
      security_and_analysis: {
        secret_scanning: { ...enabled },
        secret_scanning_push_protection: { ...enabled },
      },
    },
    [LIST]: [summary(ruleset)],
    [ONE]: ruleset,
    [CODEQL]: { state: "configured" },
    [WORKFLOWS]: {
      total_count: workflows.length,
      workflows: structuredClone(workflows),
    },
    [SECRETS]: {
      total_count: secrets.length,
      secrets: structuredClone(secrets),
    },
    [REPO_SECRETS]: { total_count: 0, secrets: [] },
  };
}
const summary = ({ id, name, target, enforcement }) => ({
  id,
  name,
  target,
  enforcement,
});
const rule = (ruleset, type) =>
  ruleset.rules.find((r) => r.type === type).parameters;

const drop = (type) => (_, s) =>
  (s.rules = s.rules.filter((r) => r.type !== type));
const param = (type, values) => (_, s) => Object.assign(rule(s, type), values);
const ruleset = (values) => (_, s) => Object.assign(s, values);
const branches = (include, exclude = []) =>
  ruleset({ conditions: { ref_name: { include, exclude } } });
const off = (key) => (d) =>
  (d[REPO].security_and_analysis[key].status = "disabled");
const bypass = ruleset({
  bypass_actors: [{ actor_type: "RepositoryRole", actor_id: 5 }],
});
const hidden = (_, s) => delete s.bypass_actors;
const all =
  (...edits) =>
  (d, s) =>
    edits.forEach((edit) => edit(d, s));

// 101 disabled rulesets ahead of the matching one.
function onPage2(d) {
  for (let id = 2; id < 103; id++) {
    const other = { ...d[ONE], id, enforcement: "disabled", rules: [] };
    d[`${LIST}/${id}`] = other;
    d[LIST].unshift(summary(other));
  }
}

// One workflow's state on GitHub; with no state it is missing.
const workflow = (file, state) => (d) => {
  const all = d[WORKFLOWS].workflows;
  const i = all.findIndex((w) => w.path.endsWith(`/${file}.yml`));
  if (state) all[i].state = state;
  else all.splice(i, 1);
};
// 100 other workflows ahead of the expected ones.
const workflowsOnPage2 = (d) =>
  d[WORKFLOWS].workflows.unshift(
    ...Array.from({ length: 100 }, (_, i) => ({
      name: `Other ${i}`,
      path: `.github/workflows/other-${i}.yml`,
      state: "active",
    })),
  );
const withoutSecrets =
  (...names) =>
  (d) =>
    (d[SECRETS].secrets = d[SECRETS].secrets.filter(
      (s) => !names.includes(s.name),
    ));
// The secrets set for the whole repository.
const repositorySecrets =
  (...names) =>
  (d) =>
    (d[REPO_SECRETS].secrets = names.map((name) => ({ name })));

module.exports = {
  ...{ REPO_SECRETS, repositorySecrets },
  ...{ CODEQL, WORKFLOWS, SECRETS, workflow, workflowsOnPage2, withoutSecrets },
  ...{ REPO, LIST, ONE, matching, summary, onPage2 },
  ...{ drop, param, ruleset, branches, off, bypass, hidden, all },
};
