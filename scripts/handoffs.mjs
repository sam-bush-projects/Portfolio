// `npm run handoffs`: the open handoffs with the next action of each, and the
// cleanup that is due (spec: docs/specs/usage-handoff.md). A handoff is
// `docs/handoffs/*.md`, not `_template.md`, in the working tree. It is open unless
// its spec is `implemented` or `superseded`. Prints one `open:` line each, by file
// name, or `handoffs: nothing to pick up`. Then one `cleanup:` line per finished
// handoff, per local branch that would change nothing if merged into
// origin/master (not `master` or the current one), and per worktree under
// `.claude/worktrees/` on such a branch, or `handoffs: nothing to clean up`.
// Read-only, never fetches. Exit 0, or 1 with one `handoffs:` line on stderr and
// nothing on stdout when git fails or origin/master is missing.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeTools } from "./merge-tree.mjs";

/** @returns {never} */
function fail(reason) {
  process.stderr.write(`handoffs: ${reason.replace(/\s*\n\s*/g, " ")}\n`);
  process.exit(1);
}

const { git, addsNothing, requireMergeTree } = mergeTools(fail);

/** Git's stdout, or a failure with the first line of its error. */
function gitOutput(...args) {
  const { status, stdout, stderr } = git(...args);
  if (status !== 0) fail(stderr.trim().split("\n")[0] || `git exit ${status}`);
  // Only the end: `%(HEAD)` starts a line with a space.
  return stdout.trimEnd();
}

/** A frontmatter value without its trailing `# comment` or quotes, or "". */
function frontmatter(text, key) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const value = new RegExp(`^${key}:(.*)$`, "m").exec(block)?.[1] ?? "";
  return value
    .replace(/\s#.*$/, "")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
}

/** The lines under `## <heading>`, up to the next `##` heading. */
function section(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trimEnd() === `## ${heading}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return end < 0 ? rest : rest.slice(0, end);
}

/** The first slice that is not merged, with its state. */
function nextSlice(text) {
  // The second table line is the `| - |` divider.
  const [header = [], , ...rows] = section(text, "Slices")
    .filter((l) => l.startsWith("|"))
    .map((l) => l.split("|").map((cell) => cell.trim()));
  if (rows.length === 0) return "no slices";
  const state = header.indexOf("State");
  const row = rows.find((r) => r[state] !== "merged");
  if (!row) return "all slices merged";
  return `slice ${row[header.indexOf("#")]} ${row[state]}`;
}

/** The handoff's `open:` line, or its `cleanup:` line when its spec is finished. */
function handoffLine(root, file) {
  const text = readFileSync(join(root, "docs/handoffs", file), "utf8");
  const spec = frontmatter(text, "spec");
  const hasSpec = spec !== "" && spec !== "none";
  if (hasSpec && existsSync(join(root, spec))) {
    const specText = readFileSync(join(root, spec), "utf8");
    const status = frontmatter(specText, "status");
    if (status === "implemented" || status === "superseded")
      return `cleanup: docs/handoffs/${file} (spec ${status})`;
  }
  const slice = hasSpec ? nextSlice(text) : "no slices";
  const next = section(text, "Next session").join("\n");
  const now = /^Now:[ \t]*(\S.*)$/m.exec(next)?.[1].trim() ?? "none";
  return `open: docs/handoffs/${file} · ${slice} · Now: ${now}`;
}

/** The `cleanup:` lines of merged local branches, then of the worktrees on them. */
function mergedCleanup() {
  requireMergeTree();
  // Full ref names: a tag may share a branch's name.
  const base = "refs/remotes/origin/master";
  // With no other branch, nothing else would notice that it is missing.
  const tree = git("rev-parse", "--verify", "--quiet", `${base}^{tree}`);
  if (tree.status !== 0)
    fail("origin/master not found; run git fetch origin master");
  const baseTree = tree.stdout.trim();
  // `%(HEAD)` is `*` for the current branch and a space for the others.
  const format = "--format=%(HEAD)%(refname)";
  const merged = gitOutput("for-each-ref", format, "refs/heads")
    .split("\n")
    .filter((l) => l.startsWith(" "))
    .map((l) => l.slice(1))
    .filter((ref) => ref !== "refs/heads/master")
    .filter((ref) => addsNothing(base, baseTree, ref));
  const name = (ref) => ref.slice("refs/heads/".length);
  const lines = merged.map(
    (ref) => `cleanup: branch ${name(ref)} (merged into origin/master)`,
  );

  const worktrees = gitOutput("worktree", "list", "--porcelain")
    .split("\n\n")
    .map((entry) => ({
      path: /^worktree (.*)$/m.exec(entry)?.[1] ?? "",
      ref: /^branch (.*)$/m.exec(entry)?.[1] ?? "",
    }));
  // The first entry is the main worktree, also when run from a linked one.
  const ours = `${worktrees[0].path}/.claude/worktrees/`;
  for (const { path, ref } of worktrees) {
    if (path.startsWith(ours) && merged.includes(ref))
      lines.push(`cleanup: worktree ${path} (branch ${name(ref)} merged)`);
  }
  return lines;
}

// The repo root, so the script also works from a subfolder.
const root = gitOutput("rev-parse", "--show-toplevel");
const dir = join(root, "docs/handoffs");
const files = existsSync(dir)
  ? readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "_template.md")
  : [];
const lines = files.sort().map((file) => handoffLine(root, file));
const open = lines.filter((l) => l.startsWith("open: "));
const cleanup = lines.filter((l) => l.startsWith("cleanup: "));
// Everything is computed before anything is printed, so a failure prints only
// its own line.
cleanup.push(...mergedCleanup());
console.log(open.join("\n") || "handoffs: nothing to pick up");
console.log(cleanup.join("\n") || "handoffs: nothing to clean up");
