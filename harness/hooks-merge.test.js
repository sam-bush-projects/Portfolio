const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runHook, toolCall } = require("./hook-run");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const bash = (command, extra) => toolCall("Bash", { command }, extra);

const MSG = {
  merge: "merge-guard: merging is for a human",
  auto: "merge-guard: auto-merge is for a human",
  queue: "merge-guard: adding to the merge queue",
  approve: "merge-guard: approving is for a human",
  default: "merge-guard: no pushes to the default branch",
  force: "merge-guard: no force-push",
  label: "merge-guard: the migration-reviewed label is for a human",
  verify: "merge-guard: never skip the pre-commit hook",
};

// [command, kind] pairs the merge guard must deny.
const DENY = [
  ["gh pr merge 12", "merge"],
  ["gh pr merge 12 --squash --delete-branch", "merge"],
  ["gh api -X PUT repos/o/r/pulls/12/merge", "merge"],
  [
    "gh api --method PUT repos/o/r/pulls/12/merge -f merge_method=squash",
    "merge",
  ],
  [
    "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
    "merge",
  ],
  // The repo flag as one word, before and after `pr`.
  ["gh --repo=o/r pr merge 12", "merge"],
  ["gh -Ro/r pr merge 12", "merge"],
  ["gh pr --repo=o/r merge 12", "merge"],
  ["gh pr -Ro/r merge 12", "merge"],
  ["gh --hostname=github.com pr merge 12", "merge"],
  ["gh pr merge 12 --auto", "auto"],
  ["gh pr --repo=o/r merge 12 --auto", "auto"],
  [
    "gh api -X PUT repos/o/r/pulls/12/ccr/auto_merge -f merge_method=squash",
    "auto",
  ],
  [
    "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'",
    "auto",
  ],
  ["gh pr review 12 --approve", "approve"],
  ["gh pr review 12 -a -b ok", "approve"],
  ["gh pr --repo=o/r review 12 --approve", "approve"],
  ["gh pr -Ro/r review 12 -a", "approve"],
  ["gh api -X POST repos/o/r/pulls/12/reviews -f event=APPROVE", "approve"],
  ["git push origin master", "default"],
  ["git push origin main", "default"],
  ["git push origin HEAD:master", "default"],
  ["git push origin feature:refs/heads/main", "default"],
  ["git push origin --delete master", "default"],
  ["git push --force origin feature", "force"],
  ["git push -f origin feature", "force"],
  ["git push --force-with-lease origin feature", "force"],
  ["git push --mirror origin", "force"],
  ["git push origin +feature", "force"],
  ["gh pr edit 12 --add-label migration-reviewed", "label"],
  ["gh issue edit 12 --add-label bug,migration-reviewed", "label"],
  [
    "gh api -X POST repos/o/r/issues/12/labels -f 'labels[]=migration-reviewed'",
    "label",
  ],
  ["git commit --no-verify -m x", "verify"],
  ["git commit -n -m x", "verify"],
  ["git commit -anm x", "verify"],
  ["git push --no-verify origin feature", "verify"],
  // Wrappers and chains.
  ["npm run check && gh pr merge 12", "merge"],
  ["true; git push origin master", "default"],
  ["false || git push -f origin x", "force"],
  ["bash -c 'gh pr merge 12'", "merge"],
  ['sh -c "git push origin master"', "default"],
  ["GIT_TRACE=1 git push origin master", "default"],
  ["env GH_DEBUG=1 gh pr merge 12", "merge"],
  ["command git push --force origin x", "force"],
  ["git -C /tmp/repo push origin master", "default"],
];

// Commands the merge guard must allow.
const ALLOW = [
  "gh pr view 12",
  "gh pr list --state open",
  "gh pr create --title t --body b",
  "gh pr diff 12",
  "gh pr checks 12",
  "gh pr review 12 --comment -b 'looks fine'",
  "gh pr --repo=o/r view 12",
  "gh pr -Ro/r review 12 --comment -b merge",
  "gh label list",
  "gh api repos/o/r/labels",
  "gh api repos/o/r/pulls/12",
  "gh api repos/o/r/pulls/12/reviews",
  "gh api repos/o/r/commits/abc/check-runs --jq '.check_runs[] | .name'",
  "git push -u origin claude/dreamy-galileo-jrp3qq",
  "git push origin claude/x",
  "git push origin feature:feature",
  "git commit -F msg.txt",
  "git commit -m 'no-verify mention in a message'",
  "git log --grep=force --oneline",
  "git fetch origin master",
  "git checkout -B claude/x origin/master",
  'echo "gh pr merge 12"',
  "printf '%s\\n' 'git push --force'",
  "grep -rn 'gh pr merge' docs",
  "npm run check",
  "",
];

describe("hooks", () => {
  for (const [command, kind] of DENY) {
    it(`AC-5: merge-guard denies (${kind}) ${command}`, () => {
      const { status, stderr } = runHook("merge-guard", bash(command));
      assert.equal(status, 2, `expected deny, got ${status}: ${stderr}`);
      assert.ok(
        stderr.startsWith(MSG[kind]),
        `expected "${MSG[kind]}…", got: ${stderr}`,
      );
    });
  }

  for (const command of ALLOW) {
    it(`AC-6: merge-guard allows ${command || "(empty)"}`, () => {
      const { status, stderr } = runHook("merge-guard", bash(command));
      assert.equal(status, 0, `expected allow, got ${status}: ${stderr}`);
    });
  }

  it("AC-6: merge-guard ignores tools other than Bash", () => {
    const { status } = runHook(
      "merge-guard",
      toolCall("Read", { file_path: "AGENTS.md" }),
    );
    assert.equal(status, 0);
  });

  describe("bare git push", () => {
    let repo;
    const git = (...args) =>
      spawnSync("git", args, { cwd: repo, env: cleanEnv(), encoding: "utf8" });

    before(() => {
      repo = fs.mkdtempSync(path.join(os.tmpdir(), "merge-guard-"));
      git("init", "-q", "-b", "master");
    });
    after(() => fs.rmSync(repo, { recursive: true, force: true }));

    it("AC-5: merge-guard denies a bare git push while on master", () => {
      git("checkout", "-q", "-B", "master");
      const { status, stderr } = runHook(
        "merge-guard",
        bash("git push", { cwd: repo }),
        { cwd: repo },
      );
      assert.equal(status, 2, stderr);
      assert.ok(stderr.startsWith(MSG.default), stderr);
    });

    it("AC-6: merge-guard allows a bare git push on a feature branch", () => {
      git("checkout", "-q", "-B", "claude/x");
      const { status, stderr } = runHook(
        "merge-guard",
        bash("git push", { cwd: repo }),
        { cwd: repo },
      );
      assert.equal(status, 0, stderr);
    });
  });
});

describe("agent-queue", () => {
  const mutation = (name) => `query='mutation { ${name}(input: {}) { id } }'`;
  for (const [command, kind] of [
    [`gh api graphql -f ${mutation("enqueuePullRequest")}`, "queue"],
    [`gh api graphql --raw-field ${mutation("enqueuePullRequest")}`, "queue"],
    [`bash -c "gh api graphql -F ${mutation("enqueuePullRequest")}"`, "queue"],
    [`gh api graphql -f ${mutation("enablePullRequestAutoMerge")}`, "auto"],
    [`gh api graphql -f ${mutation("mergePullRequest")}`, "merge"],
    ["gh api -X PUT repos/o/r/pulls/12/ccr/auto_merge", "auto"],
    ["gh pr merge 12 --auto", "auto"],
    ["gh pr merge 12", "merge"],
  ])
    it(`AC-8: merge-guard denies (${kind}) and names the command: ${command}`, () => {
      const { status, stderr } = runHook("merge-guard", bash(command));
      assert.equal(status, 2, `expected deny, got ${status}: ${stderr}`);
      assert.ok(stderr.startsWith(MSG[kind]), stderr);
      assert.ok(stderr.includes("npm run pr:queue"), stderr);
    });

  for (const command of ["npm run pr:queue 7", "npm run pr:queue -- 7 --live"])
    it(`AC-8: merge-guard allows ${command}`, () => {
      const { status, stderr } = runHook("merge-guard", bash(command));
      assert.equal(status, 0, stderr);
    });
});
