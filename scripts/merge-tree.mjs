// The simulated merge behind conflict-autofix.mjs and pr-conflicts.mjs: local
// git only, changing no file, index or ref. Each script passes its own `fail`,
// which prints one line and exits.
import { spawnSync } from "node:child_process";

/** @param {(reason: string) => never} fail */
export function mergeTools(fail) {
  function git(...args) {
    const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
    const result = spawnSync("git", args, options);
    if (result.error) fail(`git failed: ${result.error.message}`);
    // A killed git has no status, which must not read as a yes or a no.
    if (result.status === null)
      fail(`git ${args[0]} was killed by ${result.signal}`);
    return result;
  }

  const hasRef = (ref) =>
    git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`).status === 0;

  // The files that conflict when `ref` is merged into `base`, or null.
  function conflicts(base, ref) {
    // merge-tree also exits 1 for an unknown ref, so callers check the refs first.
    const flags = ["--write-tree", "--name-only", "--no-messages", "-z"];
    const { status, stdout, stderr } = git("merge-tree", ...flags, base, ref);
    if (status === 0) return null;
    if (status !== 1)
      fail(`git merge-tree failed for ${ref}: ${stderr.trim()}`);
    // The first field is the merged tree.
    return [...new Set(stdout.split("\0").slice(1).filter(Boolean))];
  }

  function requireMergeTree() {
    const version = /git version (\d+)\.(\d+)/.exec(git("version").stdout);
    const [major, minor] = [Number(version?.[1]), Number(version?.[2])];
    if (!(major > 2 || (major === 2 && minor >= 38)))
      fail("needs git 2.38 or later");
  }

  return { git, hasRef, conflicts, requireMergeTree };
}
