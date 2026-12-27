// Checks docs/handoffs/<slug>.md (docs/specs/session-per-slice.md). Returns one
// `handoffs: <file>: <problem>` message per problem; _template.md is skipped.
// A `spec: none` handoff needs only a Now: line in Next session
// (docs/specs/usage-handoff.md). A handoff whose spec is implemented or
// superseded has one problem, that it must be deleted.
const fs = require("node:fs");
const path = require("node:path");
const { frontmatter, section, table } = require("./helpers");

const SPEC_PATH = /^docs\/specs\/[a-z0-9-]+\.md$/;
const SECTIONS = ["Plan", "Slices", "Next session"];
const STATES = ["not started", "in progress", "in review", "merged"];
const FINISHED = ["implemented", "superseded"];

const numbers = (rows) =>
  rows
    .map((row) => row["#"])
    .sort((a, b) => a - b)
    .join(", ");

/** Problems in the handoff's Slices table, checked against the spec's. */
function checkSlices(rows, specText) {
  const problems = [];
  const specRows = table(section(specText, "Slices") ?? "");
  if (specRows.length && numbers(rows) !== numbers(specRows)) {
    problems.push(
      `slice numbers (${numbers(rows)}) differ from the spec's (${numbers(specRows)})`,
    );
  }
  for (const { "#": number, State: state, Branch: branch } of rows) {
    if (!STATES.includes(state)) {
      problems.push(`slice ${number} has unknown state \`${state}\``);
    } else if (["in review", "merged"].includes(state) && !branch) {
      problems.push(`slice ${number} is ${state} with no branch`);
    }
  }
  if (rows.filter((row) => row.State === "in progress").length > 1) {
    problems.push("more than one slice is in progress");
  }
  return problems;
}

/** frontmatter(), with {} for YAML that does not parse. */
function safeFrontmatter(text) {
  try {
    return frontmatter(text);
  } catch {
    return {};
  }
}

function checkFile(root, text) {
  const data = safeFrontmatter(text);
  if (Object.keys(data).length === 0) return ["missing or invalid frontmatter"];

  if (data.spec === "none") {
    const next = section(text, "Next session") ?? "";
    return /^Now:[ \t]*\S/m.test(next)
      ? []
      : ["spec: none needs a Now: line in Next session"];
  }

  const problems = [];
  const spec = String(data.spec ?? "");
  let specText = "";
  if (!spec) {
    problems.push("frontmatter has no `spec:`");
  } else if (!SPEC_PATH.test(spec) || !fs.existsSync(path.join(root, spec))) {
    problems.push(`spec \`${spec}\` is not a file in docs/specs/`);
  } else {
    specText = fs.readFileSync(path.join(root, spec), "utf8");
    const { status } = safeFrontmatter(specText);
    if (FINISHED.includes(status)) {
      return [`spec is ${status}; delete this handoff`];
    }
  }
  for (const name of SECTIONS) {
    if (!section(text, name)?.trim()) {
      problems.push(`missing or empty \`## ${name}\``);
    }
  }
  const slices = section(text, "Slices");
  if (slices?.trim()) {
    problems.push(...checkSlices(table(slices), specText));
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
