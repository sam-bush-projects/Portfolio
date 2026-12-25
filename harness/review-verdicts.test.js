const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { repoRoot, readText, readJson, section } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const script = path.join(repoRoot, "scripts/review-verdicts.mjs");
const LIST = ".github/security-paths.txt";
const PATTERNS = "# sensitive\n\nscripts/**\n**/auth/**\nsecret/**\n";
const required = (paths) =>
  `review-verdicts: security review required: ${paths}\n`;
const NOT_NEEDED = "review-verdicts: security review not needed\n";

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

// A repo on branch `work`, whose base commit is `master` and `origin/master`.
function repo(list = PATTERNS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-verdicts-"));
  temps.push(dir);
  const options = { cwd: dir, env: cleanEnv(), encoding: "utf8" };
  const git = (...args) => execFileSync("git", args, options);
  const commit = (files = {}) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", "change");
  };
  git("init", "-q", "-b", "master");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  commit({ "scripts/tool.mjs": "tool\n", ...(list && { [LIST]: list }) });
  git("update-ref", "refs/remotes/origin/master", "HEAD");
  git("switch", "-q", "--no-track", "-c", "work");
  const run = (...args) => {
    assert.ok(fs.existsSync(script), "scripts/review-verdicts.mjs is missing");
    return spawnSync(process.execPath, [script, ...args], options);
  };
  return { dir, git, commit, run };
}

function assertAnswer({ status, stdout, stderr }, expected) {
  assert.equal(stdout, expected, stderr);
  assert.equal(status, 0);
}

const changes = {
  "a listed path": [
    (r) => r.commit({ "src/auth/login.ts": "x\n" }),
    required("src/auth/login.ts"),
  ],
  "a dot-named folder under a ** glob": [
    (r) => r.commit({ "src/auth/.well-known/x.ts": "x\n" }),
    required("src/auth/.well-known/x.ts"),
  ],
  "a rename out of a listed path": [
    (r) => {
      fs.mkdirSync(path.join(r.dir, "lib"));
      r.git("mv", "scripts/tool.mjs", "lib/tool.mjs");
      r.commit();
    },
    required("scripts/tool.mjs"),
  ],
  "only other files": [(r) => r.commit({ "src/a.ts": "x\n" }), NOT_NEEDED],
  "only Markdown and tests": [
    (r) =>
      r.commit({
        "scripts/README.md": "x\n",
        "src/auth/login.test.ts": "x\n",
        "src/auth/login.spec.ts": "x\n",
      }),
    NOT_NEEDED,
  ],
  "a listed path changed on master only, after the branch point": [
    (r) => {
      r.commit({ "src/a.ts": "x\n" });
      r.git("switch", "-q", "master");
      r.commit({ "scripts/later.mjs": "x\n" });
      r.git("update-ref", "refs/remotes/origin/master", "HEAD");
      r.git("switch", "-q", "work");
    },
    NOT_NEEDED,
  ],
};

const errors = {
  "a missing list": [
    (r) => {
      r.git("rm", "-q", LIST);
      r.commit();
    },
  ],
  "a list with only comments": [
    (r) => r.commit({ [LIST]: "# nothing\n\n# here\n" }),
  ],
  "an unknown base": [
    (r) => r.commit({ "src/a.ts": "x\n" }),
    ["--base", "no-such-ref"],
  ],
};

const words = (text) => text.trim().split(/\s+/);
const paths = {
  true: words(`
    .github/workflows/check.yml .github/workflows/x.test.yml
    .github/rulesets/master.json .claude/hooks/merge-guard.cjs
    .githooks/pre-commit scripts/push-merge.sh backend/createApp.js
    backend/db/seed.sql k8s-admin/github-deploy.yaml
    nginx/templates/default.conf.template Dockerfile.front compose.smoke.yml
  `),
  false: words(`
    docs/specs/README.md backend/test/app.test.js
    frontend/src/components/Blog.tsx harness/helpers.js
  `),
};

const stepsOf = (file) => section(readText(file), "Steps") ?? "";
// One numbered step, with its indented sub-bullets.
const numbered = (text) => text.split(/^(?=\d+\. )/m);
const openPrStep = (n) =>
  numbered(stepsOf(".claude/skills/open-pr/SKILL.md")).find((s) =>
    s.startsWith(`${n}. `),
  ) ?? "";
const sentences = (text) => text.split(/(?<=\.)\s+|\n/);

describe("review-verdicts", () => {
  for (const [name, [change, expected]] of Object.entries(changes)) {
    it(`AC-1: ${name}; exit 0`, () => {
      const r = repo();
      change(r);
      // Once with the default base (origin/master), once with --base.
      assertAnswer(r.run(), expected);
      assertAnswer(r.run("--base", "master"), expected);
    });
  }

  it("AC-1: a list the base does not have yet is used; exit 0", () => {
    const r = repo(null);
    r.commit({ [LIST]: PATTERNS, "scripts/new.mjs": "x\n" });
    assertAnswer(r.run(), required("scripts/new.mjs"));
  });

  it("AC-2: a pattern the branch removes still requires the review", () => {
    const r = repo();
    r.commit({ [LIST]: "scripts/**\n", "secret/key.ts": "x\n" });
    assertAnswer(r.run(), required("secret/key.ts"));
  });

  it("AC-2: a pattern removed earlier still counts with a later --base", () => {
    const r = repo();
    r.commit({ [LIST]: "scripts/**\n" });
    r.commit({ "secret/key.ts": "x\n" });
    assertAnswer(r.run("--base", "HEAD~1"), required("secret/key.ts"));
  });

  for (const [name, [change, args = []]] of Object.entries(errors)) {
    it(`AC-2: ${name} gives one stderr line; exit 2`, () => {
      const r = repo();
      change(r);
      const { status, stdout, stderr } = r.run(...args);
      assert.match(stderr, /^review-verdicts: [^\n]+\n$/);
      assert.equal(stdout, "");
      assert.equal(status, 2);
    });
  }

  for (const [sensitive, list] of Object.entries(paths)) {
    for (const file of list) {
      it(`AC-3: ${file} is sensitive: ${sensitive}`, async () => {
        const url = pathToFileURL(
          path.join(repoRoot, "scripts/security-paths.mjs"),
        );
        const { parsePatterns, sensitivePaths } = await import(url.href);
        assert.deepEqual(
          sensitivePaths([file], parsePatterns(readText(LIST))),
          sensitive === "true" ? [file] : [],
        );
      });
    }
  }

  it("AC-4: open-pr step 7 runs both checks before the push", () => {
    const step = openPrStep(7);
    const at = [
      step.indexOf("npm run review:verdicts"),
      step.indexOf("/security-review"),
      step.lastIndexOf("git push -u origin <branch>"),
    ];
    assert.ok(!at.includes(-1), `step 7 lacks a command: ${at}`);
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
    );
  });

  it("AC-4: open-pr step 7 says who stops, accepts and what stays out", () => {
    const step = openPrStep(7);
    assert.ok(
      sentences(step).some(
        (s) => /HIGH (or|and) MEDIUM/.test(s) && /\bstop/i.test(s),
      ),
      "no stop on a HIGH or MEDIUM finding",
    );
    assert.match(step, /only the human[^.]*\baccept/i);
    assert.ok(
      sentences(step).some(
        (s) => /exploit/i.test(s) && /\b(no|not|never|without|out)\b/i.test(s),
      ),
      "exploit details are not kept out of the PR body",
    );
  });

  for (const n of [11, 13]) {
    it(`AC-4: open-pr step ${n} points to step 7`, () => {
      assert.match(openPrStep(n), /step 7\b/i);
    });
  }

  it("AC-4: the PR template has a Security review: line", () => {
    const template = readText(".github/pull_request_template.md");
    assert.match(section(template, "Commands run"), /^- Security review:/m);
  });

  it("AC-4: reviewer has the rate-limit check as blocking", () => {
    const rule =
      numbered(stepsOf(".claude/agents/reviewer.md")).find((s) =>
        /rate.limit/i.test(s),
      ) ?? "";
    for (const word of [
      /blocking/i,
      /public/i,
      /e-?mail/i,
      /sign(s|ing)?( someone)?[ -]in/i,
      /IPv6/,
    ]) {
      assert.match(rule, word);
    }
  });

  it("AC-4: add-endpoint asks for a rate limit", () => {
    assert.match(
      stepsOf(".claude/skills/add-endpoint/SKILL.md"),
      /rate.limit/i,
    );
  });

  it("AC-4: package.json has the review:verdicts script", () => {
    assert.equal(
      readJson("package.json").scripts["review:verdicts"],
      "node scripts/review-verdicts.mjs",
    );
  });
});
