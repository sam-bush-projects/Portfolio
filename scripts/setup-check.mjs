// Compares GitHub's settings with what the repo expects: `npm run setup:check [-- --repo owner/name]`.
// Checks the ruleset, secret scanning, CodeQL, workflows and the deploy's secret names, and lists
// the live procedures still waiting. Spec: docs/specs/setup-check.md; fixes: docs/setup.md.
// Read-only (GET calls). Exit 0: nothing fails. Exit 1: a `fail` line. Exit 2: bad arguments or
// any `gh` error or odd answer, except HTTP 403 or 404 on the CodeQL and secrets calls (`skip`).
// Node built-ins only.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const RULESET = new URL("../.github/rulesets/master.json", import.meta.url);
const IMAGES = new URL("../.github/workflows/images.yml", import.meta.url);
const INDEX = new URL("../docs/specs/README.md", import.meta.url);
const WORKFLOWS = [
  "check",
  "integration",
  "e2e",
  "images",
  "retro",
  "template-sync",
];
function die(reason) {
  process.stderr.write(`setup-check: ${reason.replace(/\s+/g, " ").trim()}\n`);
  process.exit(2);
}
process.on("uncaughtException", (e) => die(`unexpected error: ${e.message}`));
const isObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

// One `gh api` GET. Any error ends the script, but with `maySkip` an HTTP 403 or 404 returns
// `{ denied: status }`.
function get(path, maySkip = false) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const r = spawnSync("gh", ["api", path], options);
  if (r.error?.code === "ENOENT") die(`gh not found, cannot call ${path}`);
  const denied = maySkip && /\(HTTP (403|404)\)/.exec(r.stderr ?? "")?.[1];
  if (r.status !== 0 && denied) return { denied };
  if (r.status !== 0)
    die(`gh api ${path} failed: ${r.error?.message ?? r.stderr}`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return die(`gh api ${path} did not return JSON`);
  }
}
const expect = (ok, path) =>
  ok || die(`gh api ${path} returned an unexpected shape`);

// Page by page: `--paginate` can stop early in cloud sessions. `key` names the list when the
// answer is an object. With `maySkip`, a denied call returns `{ denied }`.
function list(path, { key, maySkip } = {}) {
  const items = [];
  for (let page = 1; ; page++) {
    const answer = get(`${path}?per_page=100&page=${page}`, maySkip);
    if (answer?.denied) return answer;
    const found = key ? answer?.[key] : answer;
    expect(Array.isArray(found) && found.every(isObject), path);
    items.push(...found);
    if (found.length < 100) return items;
  }
}

// Does GitHub's value hold everything expected? Extra keys and list order don't matter.
function matches(want, got) {
  if (Array.isArray(want)) {
    if (!Array.isArray(got) || got.length !== want.length) return false;
    const left = [...got];
    return want.every((w) => {
      const i = left.findIndex((g) => matches(w, g));
      return i >= 0 && left.splice(i, 1).length > 0;
    });
  }
  if (!isObject(want)) return want === got;
  return (
    isObject(got) && Object.keys(want).every((k) => matches(want[k], got[k]))
  );
}

// Whether a ruleset's branch patterns cover the default branch.
function covers({ conditions }, branch) {
  const names = ["~DEFAULT_BRANCH", "~ALL", `refs/heads/${branch}`];
  const hit = (patterns) => patterns?.some((p) => names.includes(p));
  const ref = conditions?.ref_name;
  return Boolean(hit(ref?.include)) && !hit(ref?.exclude);
}

function problems(want, ruleset) {
  const found = [];
  for (const { type, parameters = {} } of want.rules) {
    const rule = ruleset.rules.find((r) => r.type === type);
    if (!rule) found.push(`missing rule ${type}`);
    else
      for (const [key, value] of Object.entries(parameters))
        if (!matches(value, rule.parameters?.[key]))
          found.push(`${type} differs in ${key}`);
  }
  if (ruleset.bypass_actors?.length) found.push("has bypass actors");
  return found;
}

function checkRuleset(repo, branch) {
  const want = JSON.parse(readFileSync(RULESET, "utf8"));
  const active = (s) => s.enforcement === "active" && s.target === "branch";
  const sets = list(`${repo}/rulesets`)
    .filter(active)
    .map(({ id }) => {
      const path = `${repo}/rulesets/${id}`;
      const set = get(path);
      const bypass = set?.bypass_actors ?? [];
      expect(
        Array.isArray(set?.rules) &&
          set.rules.every(isObject) &&
          Array.isArray(bypass),
        path,
      );
      return set;
    })
    .filter((set) => covers(set, branch))
    .map((set) => ({ set, found: problems(want, set) }));
  const known = new Set(want.rules.map((r) => r.type));
  const extra = new Set(
    sets.flatMap(({ set }) => set.rules.map((r) => r.type)),
  );
  const info = [...extra]
    .filter((type) => !known.has(type))
    .map((type) => ["info", "ruleset", `GitHub also has the ${type} rule`]);
  const clean = sets.filter(({ found }) => !found.length);
  let result = ["ok", "ruleset"];
  if (!clean.some(({ set }) => set.bypass_actors)) {
    if (clean.length)
      result = ["skip", "ruleset", "GitHub did not show bypass_actors"];
    else {
      const each = sets.map(
        ({ set, found }) => `${set.name}: ${found.join(", ")}`,
      );
      const why = each.join("; ") || "no active ruleset on the default branch";
      result = ["fail", "ruleset", why];
    }
  }
  return [result, ...info];
}

function checkSecurity(repository) {
  return [
    ["secret-scanning", "secret_scanning"],
    ["push-protection", "secret_scanning_push_protection"],
  ].map(([name, key]) => {
    const status = repository.security_and_analysis?.[key]?.status;
    if (status === undefined)
      return ["skip", name, `GitHub did not show ${key}`];
    return status === "enabled" ? ["ok", name] : ["fail", name, `is ${status}`];
  });
}

const notVisible = (name, { denied }) => [
  "skip",
  name,
  `HTTP ${denied}, the token may not see it`,
];

function checkCodeql(repo) {
  const path = `${repo}/code-scanning/default-setup`;
  const setup = get(path, true);
  if (setup?.denied) return notVisible("codeql", setup);
  expect(typeof setup?.state === "string", path);
  return setup.state === "configured"
    ? ["ok", "codeql"]
    : ["fail", "codeql", `default setup is ${setup.state}`];
}

// The required workflows, and the opt-in `ai-review` as information.
function checkWorkflows(repo) {
  const path = `${repo}/actions/workflows`;
  const found = list(path, { key: "workflows" });
  const state = (file) => {
    const wanted = `.github/workflows/${file}.yml`;
    const workflow = found.find((w) => w.path === wanted);
    if (!workflow) return "missing";
    expect(typeof workflow.state === "string", path);
    return workflow.state;
  };
  const broken = WORKFLOWS.map((file) => [file, state(file)])
    .filter(([, is]) => is !== "active")
    .map(([file, is]) => `${file} is ${is}`);
  const result = broken.length
    ? ["fail", "workflows", broken.join(", ")]
    : ["ok", "workflows"];
  return [result, ["info", "ai-review", state("ai-review")]];
}

// The deploy job gets the `production` secrets and the repository's own, so either place counts.
// Names only: GitHub never returns a secret's value.
function checkSecrets(repo) {
  const name = "production-secrets";
  const found = [];
  for (const place of ["environments/production", "actions"]) {
    const path = `${repo}/${place}/secrets`;
    const secrets = list(path, { key: "secrets", maySkip: true });
    if (secrets.denied) return notVisible(name, secrets);
    found.push(...secrets);
  }
  const read = readFileSync(IMAGES, "utf8").match(/(?<=\bsecrets\.)\w+/g);
  const has = new Set([...found.map((s) => s.name), "GITHUB_TOKEN"]);
  const missing = [...new Set(read)].filter((secret) => !has.has(secret));
  return missing.length
    ? ["fail", name, `missing ${missing.join(", ")}`]
    : ["ok", name];
}

// Index rows with criteria waiting on a live procedure. A part naming a slice is unbuilt work.
function liveProcedures() {
  const rows = readFileSync(INDEX, "utf8").matchAll(
    /^\| *\[([\w.-]+)\]\(.*\|([^|]*)\| *$/gm,
  );
  return [...rows].flatMap(([, slug, status]) => {
    const waiting = (/\((.*)\)/.exec(status)?.[1] ?? "")
      .split(";")
      .map((part) => part.trim())
      .filter((part) => !/\bslices?\b/i.test(part))
      .filter((part) => /pending|after merge/i.test(part));
    if (!waiting.length) return [];
    return [["info", "live-procedures", `${slug}: ${waiting.join("; ")}`]];
  });
}

// The repository: --repo, then the origin remote.
function resolveRepo(args) {
  const [flag, value, ...rest] = args;
  if (flag !== undefined && flag !== "--repo") die(`unknown argument ${flag}`);
  if (flag && (!value || rest.length))
    die("usage: --repo owner/name, given once");
  let url = value;
  try {
    url ??= execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: "pipe",
    });
  } catch {
    die("no origin remote: pass --repo owner/name");
  }
  const pattern = value
    ? /^([\w.-]+\/[\w.-]+)$/
    : /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/;
  return (
    pattern.exec(url)?.[1] ??
    die(
      `cannot read a repository from ${value ?? "origin"}: pass --repo owner/name`,
    )
  );
}

const repo = `repos/${resolveRepo(process.argv.slice(2))}`;
const repository = get(repo);
expect(typeof repository?.default_branch === "string", repo);
const results = [
  ...checkRuleset(repo, repository.default_branch),
  ...checkSecurity(repository),
  checkCodeql(repo),
  ...checkWorkflows(repo),
  checkSecrets(repo),
  ...liveProcedures(),
];
// Printed only now, so a failed call leaves stdout empty.
for (const [kind, name, detail] of results)
  process.stdout.write(`${kind} ${name}${detail ? `: ${detail}` : ""}\n`);
const count = (kind) => results.filter(([k]) => k === kind).length;
const summary = ["ok", "fail", "skip", "info"].map((k) => `${count(k)} ${k}`);
process.stdout.write(`setup-check: ${summary.join(", ")}\n`);
process.exitCode = count("fail") ? 1 : 0;
