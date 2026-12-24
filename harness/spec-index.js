// Checks the index table in docs/specs/README.md: rows in slug order, one
// unpadded line each, so that two PRs that each add a spec rarely conflict.
const { section } = require("./helpers");

const IGNORE = "<!-- prettier-ignore -->";

/** The line with single spaces around its trimmed cells. */
function unpadded(line) {
  const cells = line.split(/(?<!\\)\|/).slice(1, -1);
  return `| ${cells.map((cell) => cell.trim()).join(" | ")} |`;
}

/** The linked spec of a row, or the whole row when it links none. */
function slugOf(line) {
  return /\]\(([^)]+)\.md\)/.exec(line)?.[1] ?? line;
}

/** Returns one message per problem; empty means the index is well formed. */
function checkSpecIndex(readmeText) {
  // Raw lines, because table() in helpers trims the padding away.
  const lines = (section(readmeText, "Index") ?? "").split("\n");
  const start = lines.findIndex((line) => line.startsWith("|"));
  const tableLines = lines.filter((line) => /^\s*\|/.test(line));
  const rows = tableLines.slice(2);
  if (rows.length === 0) return ["no `## Index` section with spec rows"];

  const errors = [];
  if (lines[start - 1] !== IGNORE)
    errors.push(
      `put \`${IGNORE}\` on the line directly above the table header`,
    );
  tableLines.forEach((line, i) => {
    if (line === unpadded(line)) return;
    const name = ["the header", "the separator"][i] ?? `row ${slugOf(line)}`;
    errors.push(`${name} is padded: write it as \`${unpadded(line)}\``);
  });
  rows.slice(1).forEach((row, i) => {
    const slug = slugOf(row);
    const before = slugOf(rows[i]);
    if (slug < before)
      errors.push(`row ${slug} is out of order: move it above ${before}`);
  });
  return errors.map((message) => `spec index: ${message}`);
}

module.exports = { checkSpecIndex };
