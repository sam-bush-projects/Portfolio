// `npm run review:verdicts [-- --base <ref>]`: says whether this branch needs a security
// review. Compares HEAD (committed work only) with its merge base with <ref> (default
// origin/master). A renamed file counts under both names. The globs come from
// .github/security-paths.txt: those of HEAD, of the merge base and of the merge base with
// origin/master together, so a branch can't drop one to avoid its own review, whatever
// --base is. Prints one line, exit 0; exit 2 with one stderr line when it can't tell.
import { spawnSync } from "node:child_process";
import { LIST, parsePatterns, sensitivePaths } from "./security-paths.mjs";

/** @returns {never} */
function fail(reason) {
  process.stderr.write(`review-verdicts: ${reason}\n`);
  process.exit(2);
}

function git(...args) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const { error, status, stdout, stderr } = spawnSync("git", args, options);
  if (error) fail(`git ${args[0]}: ${error.message}`);
  if (status !== 0)
    fail(
      `git ${args[0]} failed: ${stderr.trim().split("\n")[0] || `exit ${status}`}`,
    );
  return stdout;
}

// The globs in the list at a commit; none if the commit has no list.
function patternsAt(commit) {
  const found = git("ls-tree", "--full-tree", "--name-only", commit, LIST);
  return found === "" ? [] : parsePatterns(git("show", `${commit}:${LIST}`));
}

const MASTER = "origin/master";
const args = process.argv.slice(2);
let base = MASTER;
if (args.length === 2 && args[0] === "--base") base = args[1];
else if (args.length > 0) fail("usage: review-verdicts [--base <ref>]");
if (base === "" || base.startsWith("-"))
  fail(`bad base ref ${JSON.stringify(base)}`);

const from = git("merge-base", base, "HEAD").trim();
const own = patternsAt("HEAD");
if (own.length === 0) fail(`${LIST} is missing or has no paths in HEAD`);
const diff = ["diff", "--name-only", "--no-renames", "--no-relative", "-z"];
const changed = git(...diff, from, "HEAD").split("\0");
const globs = [...own, ...patternsAt(from)];
if (base !== MASTER)
  globs.push(...patternsAt(git("merge-base", MASTER, "HEAD").trim()));
const paths = sensitivePaths(changed, globs);
// A file name may hold a newline; the output stays one line.
const names = paths.join(", ").replace(/\p{Cc}/gu, "?");
const verdict = paths.length > 0 ? `required: ${names}` : "not needed";
process.stdout.write(`review-verdicts: security review ${verdict}\n`);
