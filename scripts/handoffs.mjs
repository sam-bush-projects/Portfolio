// `npm run handoffs`: the open handoffs and the next action of each (spec:
// docs/specs/usage-handoff.md). A handoff is `docs/handoffs/*.md`, not
// `_template.md`, in the working tree. It is open unless its spec is
// `implemented` or `superseded`. Prints one `open:` line each, by file name, or
// `handoffs: nothing to pick up`. Read-only, never fetches. Exit 0, or 1 with one
// `handoffs:` line on stderr when git fails.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeTools } from "./merge-tree.mjs";

/** @returns {never} */
function fail(reason) {
  process.stderr.write(`handoffs: ${reason.replace(/\s*\n\s*/g, " ")}\n`);
  process.exit(1);
}

/** The repo root, so the script also works from a subfolder. */
function repoRoot() {
  const { git } = mergeTools(fail);
  const { status, stdout, stderr } = git("rev-parse", "--show-toplevel");
  if (status !== 0) fail(stderr.trim().split("\n")[0] || `git exit ${status}`);
  return stdout.trim();
}

/** A frontmatter value without its trailing `# comment`, or "". */
function frontmatter(text, key) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const value = new RegExp(`^${key}:(.*)$`, "m").exec(block)?.[1] ?? "";
  return value.replace(/\s#.*$/, "").trim();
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

/** The handoff's `open:` line, or null when its spec is finished. */
function openLine(root, file) {
  const text = readFileSync(join(root, "docs/handoffs", file), "utf8");
  const spec = frontmatter(text, "spec");
  const hasSpec = spec !== "" && spec !== "none";
  if (hasSpec && existsSync(join(root, spec))) {
    const specText = readFileSync(join(root, spec), "utf8");
    const status = frontmatter(specText, "status");
    if (status === "implemented" || status === "superseded") return null;
  }
  const slice = hasSpec ? nextSlice(text) : "no slices";
  const next = section(text, "Next session").join("\n");
  const now = /^Now:[ \t]*(\S.*)$/m.exec(next)?.[1].trim() ?? "none";
  return `open: docs/handoffs/${file} · ${slice} · Now: ${now}`;
}

const root = repoRoot();
const dir = join(root, "docs/handoffs");
const files = existsSync(dir)
  ? readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "_template.md")
  : [];
const open = files
  .sort()
  .map((file) => openLine(root, file))
  .filter(Boolean);
console.log(open.join("\n") || "handoffs: nothing to pick up");
