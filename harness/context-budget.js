// Checks the size of the root AGENTS.md against its row in AGENTS.md Limits, and
// that no skill or agent says to read it again: it is already in context.
// See docs/specs/context-budget.md.
const fs = require("node:fs");
const path = require("node:path");
const { readLimit } = require("./helpers");

const LIMIT = "AGENTS.md size";

// A root mention: no path before it, not a package's file, not "(in context)".
const MENTION =
  /(?<![\w./-])(?<!package `?)AGENTS\.md(?![\w-])(?!`? (?:\(in context\)|of each package))/;

function checkSize(agentsMd) {
  const cap = readLimit(agentsMd, LIMIT);
  if (Number.isNaN(cap)) {
    return [`context-budget: AGENTS.md Limits has no "${LIMIT}" row`];
  }
  const bytes = Buffer.byteLength(agentsMd);
  if (bytes <= cap) return [];
  return [
    `context-budget: AGENTS.md is ${bytes} bytes, cap ${cap} (AGENTS.md Limits)`,
  ];
}

/** Repo-relative paths of the skill and agent files. */
function instructionFiles(root) {
  const list = (dir) => {
    const full = path.join(root, dir);
    return fs.existsSync(full) ? fs.readdirSync(full) : [];
  };
  return [
    ...list(".claude/skills").map((name) => `.claude/skills/${name}/SKILL.md`),
    ...list(".claude/agents")
      .filter((name) => name.endsWith(".md"))
      .map((name) => `.claude/agents/${name}`),
  ].filter((file) => fs.existsSync(path.join(root, file)));
}

// A sentence asks for a read if "read" comes before a mention in it.
function asksToRead(sentence) {
  const beforeMentions = sentence.split(MENTION).slice(0, -1);
  return /\bread\b/i.test(beforeMentions.join(" "));
}

function checkRereads(root, file) {
  const problems = [];
  let readFirst = false;
  const lines = fs.readFileSync(path.join(root, file), "utf8").split("\n");
  lines.forEach((line, i) => {
    if (line.startsWith("## ")) readFirst = line.trim() === "## Read first";
    const reread = line
      .split(/(?<=[.!?])\s+/)
      .some((s) => (readFirst ? MENTION.test(s) : asksToRead(s)));
    if (reread) {
      problems.push(
        `context-budget: ${file}:${i + 1} says to read AGENTS.md, which is already loaded; write "\`AGENTS.md\` (in context)"`,
      );
    }
  });
  return problems;
}

/** Returns one message per problem; empty means the context is within budget. */
function checkContextBudget(root) {
  const agentsMd = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
  return [
    ...checkSize(agentsMd),
    ...instructionFiles(root).flatMap((file) => checkRereads(root, file)),
  ];
}

module.exports = { checkContextBudget };
