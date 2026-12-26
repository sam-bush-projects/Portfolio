// Checks every agent file and Claude workflow against the Agents table in
// docs/models.md. Spec: docs/specs/model-selection.md
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const { frontmatter, section, table } = require("./helpers");

const DOC = "docs/models.md";
const AGENTS = ".claude/agents";
const WORKFLOWS = ".github/workflows";
const ACTION = "anthropics/claude-code-action@";
const ALLOWED = {
  model: [["opus", "sonnet", "haiku"], "opus, sonnet or haiku"],
  effort: [
    ["low", "medium", "high", "xhigh", "max"],
    "low, medium, high, xhigh or max",
  ],
};

/** The last value of `--<name>` in `claude_args`; quoted text is one argument. */
function flag(args, name) {
  const words = [...args.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    (m) => m[1] ?? m[2] ?? m[3],
  );
  let value;
  words.forEach((word, i) => {
    if (word === `--${name}`) value = words[i + 1];
    else if (word.startsWith(`--${name}=`)) value = word.slice(name.length + 3);
  });
  return value;
}

/** Model and effort of each step in a workflow that uses the Claude action. */
function claudeSteps(text) {
  return Object.values(YAML.parse(text)?.jobs ?? {})
    .flatMap((job) => job.steps ?? [])
    .filter((step) => step.uses?.startsWith(ACTION))
    .map((step) => {
      const args = String(step.with?.claude_args ?? "");
      return { model: flag(args, "model"), effort: flag(args, "effort") };
    });
}

/** One message per problem under `root`; empty means files and table agree. */
function checkModels(root) {
  const errors = [];
  const at = (file) => path.join(root, file);
  const read = (file) => fs.readFileSync(at(file), "utf8");
  const list = (dir, extension) =>
    fs.existsSync(at(dir))
      ? fs.readdirSync(at(dir)).filter((name) => extension.test(name))
      : [];

  const doc = fs.existsSync(at(DOC)) ? read(DOC) : "";
  if (!/^Checked: \d{4}-\d{2}-\d{2}$/m.test(doc))
    errors.push(`${DOC}: no Checked: YYYY-MM-DD line`);

  const listed = new Set();
  for (const row of table(section(doc, "Agents") ?? "")) {
    const runs = (row.Runs ?? "").replaceAll("`", "");
    const expected = { model: row.Model, effort: row.Effort };
    const valid = Object.entries(ALLOWED).filter(([field, [values, text]]) => {
      if (values.includes(expected[field])) return true;
      errors.push(
        `${DOC}: ${runs}: ${field} "${expected[field] ?? ""}" is not ${text}`,
      );
      return false;
    });

    // A workflow row is a path; an agent row is the agent's name.
    const isWorkflow = runs.startsWith(`${WORKFLOWS}/`);
    const file = isWorkflow ? runs : `${AGENTS}/${runs}.md`;
    listed.add(file);
    if (!fs.existsSync(at(file))) {
      errors.push(`${DOC}: ${runs}: file not found`);
      continue;
    }

    const name = isWorkflow ? file : `${runs}.md`;
    const found = isWorkflow
      ? claudeSteps(read(file))
      : [frontmatter(read(file))];
    // A listed workflow with no Claude step sets neither value.
    for (const settings of found.length ? found : [{}]) {
      for (const [field] of valid) {
        if (settings[field] !== expected[field])
          errors.push(
            `${name}: ${field} "${settings[field] ?? "none"}" differs from ${DOC} ("${expected[field]}")`,
          );
      }
    }
  }

  for (const name of list(AGENTS, /\.md$/)) {
    if (!listed.has(`${AGENTS}/${name}`))
      errors.push(`${name}: no row in ${DOC}`);
  }
  for (const name of list(WORKFLOWS, /\.ya?ml$/)) {
    const file = `${WORKFLOWS}/${name}`;
    if (!listed.has(file) && claudeSteps(read(file)).length > 0)
      errors.push(`${file}: no row in ${DOC}`);
  }
  return errors;
}

module.exports = { checkModels };
