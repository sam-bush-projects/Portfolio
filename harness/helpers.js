// Shared helpers for harness tests: tests that check the harness config itself.
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");

const repoRoot = path.resolve(__dirname, "..");

function readText(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

function readJson(relPath) {
  return JSON.parse(readText(relPath));
}

function readYaml(relPath) {
  return YAML.parse(readText(relPath));
}

function workflowFiles() {
  const dir = path.join(repoRoot, ".github", "workflows");
  return fs
    .readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `.github/workflows/${name}`);
}

/** Every `uses: actions/setup-node` step across all jobs of a workflow. */
function setupNodeSteps(workflow) {
  return Object.values(workflow.jobs ?? {})
    .flatMap((job) => job.steps ?? [])
    .filter((step) => /^actions\/setup-node@/.test(step.uses ?? ""));
}

function exists(relPath) {
  return fs.existsSync(path.join(repoRoot, relPath));
}

/** Parse leading `---` YAML frontmatter. Returns {} when there is none. */
function frontmatter(markdown) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  return match ? (YAML.parse(match[1]) ?? {}) : {};
}

/** The `## ` headings of a Markdown document, in order. */
function h2Headings(markdown) {
  return [...markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
}

/** Body of the `## <heading>` section (up to the next `## `), or null. */
function section(markdown, heading) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^## /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

/**
 * Rows of the first Markdown table in `text`, as objects keyed by header. `\|`
 * is a pipe inside a cell, not a cell border.
 */
function table(text) {
  const rows = text
    .split("\n")
    .filter((line) => /^\s*\|/.test(line))
    .map((line) =>
      line
        .trim()
        .replace(/^\||(?<!\\)\|$/g, "")
        .split(/(?<!\\)\|/)
        .map((cell) => cell.replaceAll("\\|", "|").trim()),
    );
  if (rows.length < 2) return [];
  const [header, , ...body] = rows;
  return body.map((cells) =>
    Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ""])),
  );
}

/** The integer `Value` of a row in the AGENTS.md Limits table, or NaN. */
function readLimit(agentsMd, name) {
  const rows = table(section(agentsMd, "Limits") ?? "");
  return Number.parseInt(rows.find((row) => row.Limit === name)?.Value, 10);
}

/** Relative Markdown link targets (no scheme, no pure #anchor), fragment removed. */
function relativeLinks(markdown) {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter(
      (href) => !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("#"),
    )
    .map((href) => href.split("#")[0]);
}

/** Workspace folders listed in the root package.json. */
function workspaces() {
  return readJson("package.json").workspaces ?? [];
}

module.exports = {
  exists,
  frontmatter,
  h2Headings,
  section,
  table,
  readLimit,
  relativeLinks,
  workspaces,
  repoRoot,
  readText,
  readJson,
  readYaml,
  workflowFiles,
  setupNodeSteps,
};
