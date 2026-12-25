// Checks the size of the root AGENTS.md against its row in AGENTS.md Limits, that
// no skill or agent says to read it again (it is already in context), and that
// each .claude/rules/ file has paths that match and a pointer in AGENTS.md.
// See docs/specs/context-budget.md.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { cleanEnv } = require("../test-support/clean-env.cjs");
const { frontmatter, readLimit } = require("./helpers");

const LIMIT = "AGENTS.md size";

// A root mention: no path before it, not a package's file, not "(in context)".
const MENTION =
  /(?<![\w./-])(?<!package(?:'s)? `?)(?:\.\/)?AGENTS\.md(?![\w-])(?!`? (?:\(in context\)|of each package))/;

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

/** The `paths:` globs of a rule file; empty if it has no usable list. */
function rulePaths(markdown) {
  try {
    const { paths } = frontmatter(markdown);
    const isList = Array.isArray(paths);
    return isList && paths.every((p) => typeof p === "string") ? paths : [];
  } catch {
    return []; // invalid YAML
  }
}

function trackedFiles(root) {
  return execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    env: cleanEnv(),
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
}

function checkRules(root, agentsMd) {
  const dir = path.join(root, ".claude/rules");
  const names = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((name) => name.endsWith(".md"))
    : [];
  // Without rule files there is nothing to match, so no git is needed.
  const tracked = names.length ? trackedFiles(root) : [];
  return names.flatMap((name) => {
    const file = `.claude/rules/${name}`;
    const globs = rulePaths(fs.readFileSync(path.join(dir, name), "utf8"));
    const problems = globs.length
      ? globs
          .filter((glob) => !tracked.some((f) => path.matchesGlob(f, glob)))
          .map((glob) => `\`paths:\` glob "${glob}" matches no tracked file`)
      : ["`paths:` must be a non-empty list of globs"];
    if (!agentsMd.includes(file)) {
      problems.push("AGENTS.md never names it; add a pointer");
    }
    return problems.map((text) => `context-budget: ${file}: ${text}`);
  });
}

/** Returns one message per problem; empty means the context is within budget. */
function checkContextBudget(root) {
  const agentsMd = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
  return [
    ...checkSize(agentsMd),
    ...instructionFiles(root).flatMap((file) => checkRereads(root, file)),
    ...checkRules(root, agentsMd),
  ];
}

module.exports = { checkContextBudget };
