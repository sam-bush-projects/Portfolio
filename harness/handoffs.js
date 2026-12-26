// Checks docs/handoffs/<slug>.md (docs/specs/session-per-slice.md). Returns one
// `handoffs: <file>: <problem>` message per problem; _template.md is skipped.
const fs = require("node:fs");
const path = require("node:path");
const { frontmatter, section } = require("./helpers");

const SPEC_PATH = /^docs\/specs\/[a-z0-9-]+\.md$/;
const SECTIONS = ["Plan", "Slices", "Next session"];

function checkFile(root, text) {
  let data;
  try {
    data = frontmatter(text);
  } catch {
    data = {};
  }
  if (Object.keys(data).length === 0) return ["missing or invalid frontmatter"];

  const problems = [];
  const spec = String(data.spec ?? "");
  if (!spec) {
    problems.push("frontmatter has no `spec:`");
  } else if (!SPEC_PATH.test(spec) || !fs.existsSync(path.join(root, spec))) {
    problems.push(`spec \`${spec}\` is not a file in docs/specs/`);
  }
  for (const name of SECTIONS) {
    if (!section(text, name)?.trim()) {
      problems.push(`missing or empty \`## ${name}\``);
    }
  }
  return problems;
}

function checkHandoffs(root) {
  const dir = path.join(root, "docs", "handoffs");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name !== "_template.md")
    .sort()
    .flatMap((name) =>
      checkFile(root, fs.readFileSync(path.join(dir, name), "utf8")).map(
        (problem) => `handoffs: docs/handoffs/${name}: ${problem}`,
      ),
    );
}

module.exports = { checkHandoffs };
