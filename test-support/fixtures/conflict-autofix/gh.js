// Stub `gh api` for push-merge.sh: the two GitHub calls it may make, against
// the bare repo in STUB_ORIGIN. Each request is logged to STUB_LOG.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const args = process.argv.slice(2);
const method = args[args.findIndex((a) => a === "-X" || a === "--method") + 1];
const url = args.find((a) => a.startsWith("repos/"));
const body = JSON.parse(fs.readFileSync(0, "utf8"));
fs.appendFileSync(
  process.env.STUB_LOG,
  `${JSON.stringify({ method, url, body })}\n`,
);

const who = { NAME: "claude[bot]", EMAIL: "bot@example.invalid" };
const env = { ...process.env };
for (const [key, value] of Object.entries(who))
  env[`GIT_AUTHOR_${key}`] = env[`GIT_COMMITTER_${key}`] = value;
const git = (...a) =>
  execFileSync("git", ["-C", process.env.STUB_ORIGIN, ...a], {
    env,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

function refuse(message) {
  process.stderr.write(`gh: ${message} (HTTP 422)\n`);
  process.exit(1);
}

const [, ref] = /^repos\/acme\/site\/git\/refs\/(heads\/.+)$/.exec(url) ?? [];
if (method === "POST" && url === "repos/acme/site/git/commits") {
  const parents = body.parents.flatMap((p) => ["-p", p]);
  // Fails unless the tree and both parents were uploaded.
  const sha = git("commit-tree", body.tree, ...parents, "-m", body.message);
  const verified = process.env.STUB_VERIFIED !== "false";
  console.log(JSON.stringify({ sha, verification: { verified } }));
} else if (method === "PATCH" && ref) {
  const old = git("rev-parse", `refs/${ref}`);
  if (process.env.STUB_PATCH === "refuse") refuse("Reference update failed");
  try {
    git("merge-base", "--is-ancestor", old, body.sha);
  } catch {
    refuse("Update is not a fast forward");
  }
  git("update-ref", `refs/${ref}`, body.sha, old);
  console.log("{}");
} else refuse(`unexpected request ${method} ${url}`);
