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
});
