const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { repoRoot } = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SCRIPT = path.join(repoRoot, "scripts/conflict-autofix.mjs");
// Git quotes the second name unless asked not to.
const FILES = ["index.md", "notes é 1.md"];
const PUSH = path.join(repoRoot, "scripts/push-merge.sh");
const STUB = path.join(
  repoRoot,
  "test-support/fixtures/conflict-autofix/gh.js",
);
const BRANCH = "claude/pr-1";
const CI = ".github/workflows/ci.yml";

const temps = [];
after(() => temps.map((dir) => fs.rmSync(dir, { recursive: true })));
function temp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conflict-autofix-"));
  temps.push(dir);
  return dir;
}

// origin/master and every origin/pr/<n> edit the same lines; PR 2 edits b.md.
function repo(prs) {
  const dir = temp();
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: dir,
      env: cleanEnv(),
      encoding: "utf8",
    }).trim();
  const commit = (names, text) => {
    names.forEach((name) => fs.writeFileSync(path.join(dir, name), text));
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", text);
  };
  git("init", "-q", "-b", "master");
  const config = `user.name=T user.email=t@example.invalid commit.gpgsign=false core.quotePath=true`;
  config.split(" ").forEach((pair) => git("config", ...pair.split("=")));
  commit(FILES, "base");
  const base = git("rev-parse", "HEAD");
  commit(FILES, "master");
  git("update-ref", "refs/remotes/origin/master", "HEAD");
  for (const n of prs) {
    git("checkout", "-q", "--detach", base);
    commit(n === 2 ? ["b.md"] : FILES, `pr ${n}`);
    git("update-ref", `refs/remotes/origin/pr/${n}`, "HEAD");
  }
  git("checkout", "-q", "master");
  return { dir, git };
}

// One entry of GitHub's pulls list, cut to the fields that matter.
function pr(number, o = {}) {
  const full = "acme/site";
  return {
    number,
    draft: o.draft ?? false,
    labels: o.label ? [{ name: o.label }] : [],
    user: { login: o.user ?? "sam" },
    auto_merge: o.autoMerge ?? null,
    head: {
      ref: o.ref ?? `claude/pr-${number}`,
      repo: o.from === null ? null : { full_name: o.from ?? full },
    },
    base: { ref: "master", repo: { full_name: full } },
  };
}

function run(dir, prs, args = [], env = cleanEnv()) {
  assert.ok(fs.existsSync(SCRIPT), "scripts/conflict-autofix.mjs is missing");
  const input = typeof prs === "string" ? prs : JSON.stringify(prs);
  const options = { cwd: dir, env, encoding: "utf8", input };
  return spawnSync(process.execPath, [SCRIPT, "--list", ...args], options);
}

function numbers(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).map((entry) => entry.number);
}

// A checkout of a PR with a merge of origin/master in progress, a bare origin
// that logs what is pushed to it, and the stub gh. `both` change on both sides;
// `gone` says what the PR and master each do to gone.md; only master changes `clean`.
function merging(both = ["index.md"], gone = [], clean = "other.md") {
  const [origin, dir, bin] = [temp(), temp(), temp()];
  const env = { ...cleanEnv(), BRANCH, GITHUB_REPOSITORY: "acme/site" };
  Object.assign(env, { GH_TOKEN: "stub", STUB_ORIGIN: origin });
  env.STUB_LOG = path.join(bin, "gh.log");
  env.PATH = `${bin}${path.delimiter}${env.PATH}`;
  const script = (file, text) =>
    fs.writeFileSync(file, `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  script(path.join(bin, "gh"), `exec "${process.execPath}" "${STUB}" "$@"`);
  const options = { cwd: dir, env, encoding: "utf8", stdio: "pipe" };
  const git = (...args) => execFileSync("git", args, options).trim();
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    const nul = name.endsWith(".bin") ? "\0" : "";
    fs.writeFileSync(path.join(dir, name), `${nul}${text}\n`);
  };
  const commit = (names, text) => {
    names.forEach((name) => write(name, text));
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", text);
  };
  const change = (how) => {
    if (how === "edit") write("gone.md", "edited");
    if (how === "delete") git("rm", "-q", "gone.md");
    if (how === "rename") git("mv", "gone.md", "moved.md");
  };
  git("init", "-q", "--bare", origin);
  script(path.join(origin, "hooks/post-receive"), `cat >> "${bin}/pushed"`);
  git("init", "-q", "-b", "master");
  const config = `user.name=T user.email=t@example.invalid commit.gpgsign=false`;
  config.split(" ").forEach((pair) => git("config", ...pair.split("=")));
  commit([...both, "gone.md", clean, "keep.md"], "base");
  git("checkout", "-q", "-b", BRANCH);
  change(gone[0]);
  commit([...both, "pr.md"], "pr");
  git("checkout", "-q", "master");
  change(gone[1]);
  commit([...both, clean], "master");
  git("remote", "add", "origin", origin);
  git("push", "-q", "origin", "master", BRANCH);
  git("checkout", "-q", BRANCH);
  fs.rmSync(path.join(bin, "pushed"));
  const merge = ["merge", "--no-commit", "--no-ff", "origin/master"];
  assert.equal(spawnSync("git", merge, options).status, 1);
  // A copy, as in the workflow, so what it writes next to itself stays here.
  const copy = path.join(bin, "push-merge.sh");
  fs.copyFileSync(PUSH, copy);
  const lines = (file) =>
    fs.readFileSync(path.join(bin, file), "utf8").trim().split("\n");
  const inOrigin = (...args) => git("-C", origin, ...args);
  return {
    git,
    write,
    inOrigin,
    origin,
    reason: () => fs.readFileSync(`${copy}.reason`, "utf8"),
    resolve: () => {
      both.forEach((name) => write(name, "resolved"));
      git("add", "-A");
    },
    tip: () => inOrigin("rev-parse", `refs/heads/${BRANCH}`),
    temporary: () => inOrigin("for-each-ref", "refs/conflict-autofix"),
    pushed: () => lines("pushed"),
    requests: () => lines("gh.log").map((line) => JSON.parse(line)),
    push: (extra) => {
      assert.ok(fs.existsSync(PUSH), "scripts/push-merge.sh is missing");
      return spawnSync("bash", [copy], {
        ...options,
        env: { ...env, ...extra },
      });
    },
  };
}

describe("conflict-autofix", () => {
  // PR number, its pulls-list fields, and what its skip reason must say.
  const skipped = [
    [3, { draft: true }, /draft/i],
    [4, { label: "conflict-autofix-failed" }, /conflict-autofix-failed/],
    [5, { from: "stranger/site" }, /fork/i],
    [6, { user: "dependabot[bot]" }, /dependabot/i],
    [7, { autoMerge: { merge_method: "merge" } }, /auto.?merge/i],
    [8, { ref: "claude/x$(id)" }, /branch/i],
    [9, { label: "no-conflict-autofix" }, /no-conflict-autofix/],
    [10, { from: null }, /fork/i],
    [11, { ref: "refs/heads/master" }, /branch/i],
  ];

  it("AC-1: --list prints only PR 1, says why the rest are skipped and changes nothing; --only allows just the draft", () => {
    const { dir, git } = repo([1, 2, ...skipped.map(([n]) => n)]);
    const prs = [pr(1), pr(2), ...skipped.map(([n, o]) => pr(n, o))];
    const state = () => [git("status", "--porcelain"), git("for-each-ref")];
    const before = state();
    const result = run(dir, prs);
    assert.deepEqual(numbers(result), [1]);
    const [{ branch, files }] = JSON.parse(result.stdout);
    assert.equal(branch, "claude/pr-1");
    assert.deepEqual([...files].sort(), FILES);
    for (const [n, , reason] of skipped) {
      const line = new RegExp(`^conflict-autofix: PR ${n} skipped: (.+)$`, "m");
      assert.match(line.exec(result.stderr)?.[1] ?? "", reason, `PR ${n}`);
    }
    assert.deepEqual(state(), before);
    for (const n of [2, ...skipped.map(([n]) => n)]) {
      const only = run(dir, prs, ["--only", String(n)]);
      assert.deepEqual(numbers(only), n === 3 ? [3] : [], `--only ${n}`);
    }
  });

  it("AC-2: 7 conflicting PRs give the 5 oldest, and stderr says 2 are left", () => {
    const all = [14, 13, 12, 11, 10, 9, 8];
    const result = run(
      repo(all).dir,
      all.map((n) => pr(n)),
    );
    assert.deepEqual(numbers(result), [8, 9, 10, 11, 12]);
    assert.match(result.stderr, /^conflict-autofix: .*\b2\b.*left/m);
  });

  it("AC-2: bad input, a missing ref, a wrong argument or git 2.37 exit 2 with one stderr line", () => {
    const { dir, git } = repo([1]);
    const assertError = (result, label) => {
      assert.equal(result.status, 2, `${label}: ${result.stderr}`);
      assert.equal(result.stdout, "", label);
      assert.match(result.stderr, /^conflict-autofix: [^\n]+\n$/, label);
    };
    assertError(run(dir, "not json"), "bad JSON");
    assertError(run(dir, "{}"), "not an array");
    assertError(run(dir, [pr(1), pr(99)]), "missing PR ref");
    assertError(run(dir, [pr(1)], ["--bogus"]), "wrong argument");

    const bin = temp();
    const real = execFileSync("sh", ["-c", "command -v git"], {
      encoding: "utf8",
    }).trim();
    const stub = `#!/bin/sh
case " $* " in *" version "*|*" --version "*) echo "git version 2.37.0" ;; *) exec "${real}" "$@" ;; esac
`;
    fs.writeFileSync(path.join(bin, "git"), stub, { mode: 0o755 });
    const env = cleanEnv();
    env.PATH = `${bin}${path.delimiter}${env.PATH}`;
    assertError(run(dir, [pr(1)], [], env), "old git");

    git("update-ref", "-d", "refs/remotes/origin/master");
    assertError(run(dir, [pr(1)]), "missing origin/master");
  });

  it("AC-1: a PR with no history in common with master is skipped with a reason, and the others are listed", () => {
    const { dir, git } = repo([1]);
    git("checkout", "-q", "--orphan", "unrelated");
    git("commit", "-q", "--no-verify", "-m", "unrelated");
    git("update-ref", "refs/remotes/origin/pr/3", "HEAD");
    const result = run(dir, [pr(1), pr(3)]);
    assert.deepEqual(numbers(result), [1]);
    assert.match(result.stderr, /^conflict-autofix: PR 3 skipped: .*history/m);
  });

  it("AC-1: --only with a PR that isn't in the list prints [] and says so", () => {
    const result = run(repo([1]).dir, [pr(1)], ["--only", "99"]);
    assert.deepEqual(numbers(result), []);
    const lines = result.stderr.match(/^conflict-autofix: PR 99 .*$/gm) ?? [];
    assert.equal(lines.length, 1, result.stderr);
    assert.match(lines[0], /not (in|on|among|one of|listed)|n't (in|on)/);
  });

  it("AC-4: push-merge.sh commits the staged tree on the PR head and master, moves the branch without force and removes the temporary ref", () => {
    const m = merging(FILES);
    m.resolve();
    const tree = m.git("write-tree");
    const parents = [m.git("rev-parse", "HEAD"), m.git("rev-parse", "master")];
    const result = m.push();
    assert.equal(result.status, 0, result.stderr);
    const [post, patch, ...more] = m.requests();
    assert.deepEqual(more, []);
    const { message, ...sent } = post.body; // No author or committer.
    assert.ok(message);
    assert.deepEqual(sent, { tree, parents });
    assert.equal(patch.url, `repos/acme/site/git/refs/heads/${BRANCH}`);
    assert.deepEqual(patch.body, { sha: m.tip(), force: false });
    const made = m.inOrigin("log", "-1", "--format=%T %P", m.tip());
    assert.equal(made, [tree, ...parents].join(" "));
    // Uploaded outside refs/heads, so no workflow starts, then deleted.
    for (const line of m.pushed())
      assert.match(line, / refs\/conflict-autofix\/[0-9a-f]+$/);
    assert.equal(m.temporary(), "");
  });

  const resolved = (m) => m.resolve();
  const staged = (name, text) => (m) => {
    m.resolve();
    m.write(name, text);
    m.git("add", name);
  };
  const unstaged = (m) => (m.resolve(), m.write("index.md", "later"));
  const marked = staged("index.md", "<<<<<<< HEAD\na\n=======\nb\n>>>>>>> pr");
  const moved = (m) => {
    const args = ["-p", "HEAD", "-m", "moved", "HEAD^{tree}"];
    const sha = m.git("commit-tree", ...args);
    m.git("push", "-q", "origin", `${sha}:${BRANCH}`);
    m.resolve();
  };
  const lock = "sub/package-lock.json";
  // What is refused, the reason, what is done to the merge, and the set-up.
  const refused = [
    ["an unmerged file", /index\.md/, () => {}],
    ["an unstaged edit to a conflicted file", /index\.md/, unstaged],
    ["a leftover marker", /marker.*index\.md|index\.md.*marker/i, marked],
    ["a change to an untouched file", /keep\.md/, staged("keep.md", "x")],
    ["a change to a cleanly merged file", /other\.md/, staged("other.md", "x")],
    ["a package-lock.json", /sub\/package-lock/, resolved, { both: [lock] }],
    ["a merged workflow file", /ci\.yml/, resolved, { both: [CI] }],
    ["a binary file", /img\.bin/, resolved, { both: ["img.bin"] }],
    ...[
      ["edit", "delete"],
      ["delete", "edit"],
      ["rename", "delete"],
      ["delete", "rename"],
    ].map((gone) => [
      `a file with ${gone.join(" in the PR and ")} in master`,
      /(gone|moved)\.md .*deleted/,
      resolved,
      { gone },
    ]),
    [
      "an unverified commit",
      /verif|sign/i,
      resolved,
      { STUB_VERIFIED: "false" },
    ],
    ["a refused update", /ref|branch|422/i, resolved, { STUB_PATCH: "refuse" }],
    ["a PR branch that moved meanwhile", /ref|branch|moved|422/i, moved],
  ];

  for (const [name, reason, prepare, { both, gone, ...stub } = {}] of refused) {
    it(`AC-5: push-merge.sh refuses ${name}`, () => {
      const m = merging(both, gone);
      prepare(m);
      const before = m.tip();
      const result = m.push(stub);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /^push-merge: [^\n]+\n$/);
      assert.match(result.stderr, reason);
      assert.equal(m.tip(), before);
      assert.equal(m.temporary(), "");
    });
  }

  it("AC-4: push-merge.sh pushes a workflow file that only master changed", () => {
    const m = merging(["index.md"], [], CI);
    m.resolve();
    const result = m.push();
    assert.equal(result.status, 0, result.stderr);
  });

  it("AC-7: push-merge.sh leaves each refusal reason next to itself, marked when GitHub refused", () => {
    const noUpload = (m) => {
      m.resolve();
      const hook = path.join(m.origin, "hooks/pre-receive");
      fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    };
    const other = { GITHUB_REPOSITORY: "acme/other" }; // The stub refuses it.
    for (const [name, github, prepare, stub] of [
      ["unmerged", false, () => {}],
      ["marker", false, marked],
      ["upload", true, noUpload],
      ["commit", true, resolved, other],
      ["unverified", true, resolved, { STUB_VERIFIED: "false" }],
      ["update", true, resolved, { STUB_PATCH: "refuse" }],
    ]) {
      const m = merging();
      prepare(m);
      const result = m.push(stub);
      assert.equal(result.status, 1, `${name}: ${result.stderr}`);
      assert.match(result.stderr, /^push-merge: [^\n]+\n$/, name);
      const reason = m.reason();
      assert.match(reason, /^[^\n]+\n$/, name);
      assert.equal(reason.startsWith("GitHub: "), github, `${name}: ${reason}`);
      const text = reason.trim().replace(/^GitHub: /, "");
      assert.ok(result.stderr.includes(text), `${name}: ${reason}`);
    }
  });

  it("AC-8: retro:collect counts claude[bot] commits as agent commits, and its comment as no review", () => {
    const bot = (id) => `${id}+claude[bot]@users.noreply.github.com`;
    // The commit after the agent's, by PR number, and whether it is an agent's.
    const second = [
      [bot(209825114), true],
      [bot(41898282), true],
      ["jean-claude@example.com", false],
      ["12+claude@users.noreply.github.com", false],
      ["claude[bot]@example.com", false],
    ];
    const dir = temp();
    const date = "2026-12-20T10:00:00Z";
    const data = {
      "repos/o/r/pulls": second.map((_, i) => ({
        number: i + 1,
        title: "feat",
        merged_at: date,
        updated_at: date,
      })),
    };
    second.forEach(([email], i) => {
      const trailer = "feat\n\nClaude-Session: https://claude.ai/code/x";
      data[`repos/o/r/pulls/${i + 1}/commits`] = [
        { sha: "a", commit: { message: trailer } },
        { sha: "b", commit: { message: "Merge", author: { email } } },
      ];
    });
    const login = "github-actions[bot]";
    data["repos/o/r/issues/1/comments"] = [
      { user: { login }, body: "<!-- conflict-autofix -->\nx" },
      { user: { login }, body: "Blocking: None" },
    ];
    const gh = `#!/usr/bin/env node
const route = process.argv.at(-1).split("?")[0];
const data = ${JSON.stringify(data)};
const empty = route.endsWith("check-runs") ? { check_runs: [] } : [];
process.stdout.write(JSON.stringify(data[route] ?? empty));
`;
    fs.writeFileSync(path.join(dir, "gh"), gh, { mode: 0o755 });
    const env = cleanEnv();
    env.PATH = `${dir}${path.delimiter}${env.PATH}`;
    const script = path.join(repoRoot, "scripts/retro-collect.mjs");
    const args = ["--since", "2026-12-20", "--until", "2026-12-20"];
    const result = spawnSync(
      process.execPath,
      [script, ...args, "--repo", "o/r", "--json"],
      { cwd: dir, env, encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const { prs } = JSON.parse(result.stdout);
    assert.equal(
      prs[0].review_rounds,
      null,
      "the autofix comment is no review",
    );
    for (const [i, pr] of prs.entries()) {
      const [email, agent] = second[i];
      const counts = [pr.agent_commits, pr.human_commits];
      assert.deepEqual(counts, agent ? [2, 0] : [1, 1], email);
      assert.equal(pr.needs_look.length, agent ? 0 : 1, email);
    }
  });
});
