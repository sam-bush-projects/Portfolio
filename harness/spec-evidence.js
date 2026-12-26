// Checks each open question's options table (docs/evidence.md): one recommended
// row, known basis labels, the source each label needs, and trend sources fresh
// at the spec's evidence-date.
const fs = require("node:fs");
const path = require("node:path");
const { section, table, frontmatter, readLimit } = require("./helpers");

// Exempt until next changed: the specs that listed questions without an options
// table when this check was added.
const LEGACY_NO_EVIDENCE = [
  "agent-commits",
  "agent-queue",
  "api-rate-limit",
  "approval-rules",
  "backend-image",
  "blog-editorial-style",
  "blog-post-pages",
  "compose-restart",
  "conflict-autofix",
  "context-budget",
  "cross-pr-conflicts",
  "desktop-look",
  "fast-feedback",
  "frontend-image",
  "grill-me",
  "image-pipeline",
  "k8s-deploy",
  "k8s-hardening",
  "lan-address",
  "merge-master-before-push",
  "model-selection",
  "pr-hygiene",
  "pre-push-review",
  "public-cutover",
  "refactor-step",
  "retro-collect-accuracy",
  "review-verdicts",
  "session-per-slice",
  "setup-check",
  "subagents",
  "tailscale-oidc",
  "template-sync",
  "vertical-slices",
  "work-projects",
];

const NOT_SPECS = ["README.md", "_template.md"];
const LIMIT = "Trend source max age";
const LABELS = ["data", "practice", "trend", "judgment"];
const COLUMNS = "Option|Basis|Evidence|Source";
const ITEM = /^(?:[-*+]|\d+[.)]) /;
// A list item, heading, table row, default or line that ends in "?".
const MAYBE_ASKS =
  /^\s*(?:(?:[-*+]|\d+[.)]|#+)\s|\|)|default:|\?[^\p{L}\p{N}]*$/iu;

/**
 * Each list item under Open questions, as its lines up to the next one. Text
 * with no item is one question, so another form doesn't pass unchecked.
 */
function openQuestions(text) {
  const lines = (section(text, "Open questions") ?? "").trim().split("\n");
  // Below the first line only "None open." counts: a question's own text may
  // have a line that starts with "None".
  const isNone = (line, i) =>
    (i === 0 ? /^(?:- )?None\b/ : /^(?:- )?None open\.?\s*$/).test(line);
  const items = lines.filter((line, i) => ITEM.test(line) && !isNone(line, i));
  if (items.length === 0) {
    // The template's guide text may still stand above "None open.", but not
    // a line that may be a question.
    const asks = lines.some(
      (line, i) => !isNone(line, i) && MAYBE_ASKS.test(line),
    );
    const none = isNone(lines[0], 0) || (!asks && lines.some(isNone));
    return lines[0] === "" || none ? [] : [lines];
  }
  const questions = [];
  for (const line of lines) {
    if (ITEM.test(line)) questions.push([line]);
    else questions.at(-1)?.push(line);
  }
  return questions;
}

/** Months since year 0. */
const monthIndex = (year, month) => Number(year) * 12 + Number(month) - 1;

const yearMonth = (months) =>
  `${Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}`;

/** The month of each `YYYY-MM` in `source`, not counting links or code. */
function sourceMonths(source) {
  const text = source.replace(/`[^`]*`|https:\/\/\S+/g, "");
  return [...text.matchAll(/\b(\d{4})-(0[1-9]|1[0-2])\b/g)].map((m) =>
    monthIndex(m[1], m[2]),
  );
}

/** Problems with one table row. `read` is the month of evidence-date, or NaN. */
function checkRow(row, read, maxAge) {
  const option = row.Option.replaceAll("**", "")
    .replace("(recommended)", "")
    .trim();
  const linked = /https:\/\/\S+/.test(row.Source);
  const errors = [];
  for (const label of row.Basis.split(",").map((part) => part.trim())) {
    if (!LABELS.includes(label)) {
      errors.push(`row "${option}" has unknown basis "${label}"`);
      continue;
    }
    const dates = label === "trend" ? sourceMonths(row.Source) : [];
    const missing =
      (label === "data" && !/`[^`]+`/.test(row.Source)) ||
      (label === "practice" && !linked) ||
      (label === "trend" && (!linked || dates.length === 0));
    // With no dates this is Infinity, which is never too old.
    const oldest = Math.min(...dates);
    if (missing) errors.push(`row "${option}" (${label}) has no source`);
    else if (read - oldest > maxAge)
      errors.push(
        `row "${option}" trend source dated ${yearMonth(oldest)} is older than ${maxAge} months before evidence-date`,
      );
  }
  return errors;
}

/** Problems with one question; `lines` start with its list item. */
function checkQuestion(lines, read, maxAge) {
  const rows = lines[0].startsWith("- ") ? table(lines.join("\n")) : [];
  if (Object.keys(rows[0] ?? {}).join("|") !== COLUMNS)
    return ["has no options table"];
  const found = rows.filter((r) => r.Option.includes("(recommended)")).length;
  const errors =
    found === 1 ? [] : [`needs exactly one (recommended) row, found ${found}`];
  return errors.concat(rows.flatMap((row) => checkRow(row, read, maxAge)));
}

function checkSpec(text, maxAge) {
  const questions = openQuestions(text);
  if (questions.length === 0) return [];
  const date = String(frontmatter(text)["evidence-date"] ?? "");
  const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(date);
  const errors = match ? [] : ["frontmatter has no evidence-date"];
  // With no date there is no age to check.
  const read = match ? monthIndex(match[1], match[2]) : NaN;
  questions.forEach((lines, i) => {
    for (const problem of checkQuestion(lines, read, maxAge))
      errors.push(`open question ${i + 1} ${problem}`);
  });
  return errors;
}

/** Returns one message per problem; empty means every table holds up. */
function checkSpecEvidence(specsDir, agentsMd) {
  const maxAge = readLimit(agentsMd, LIMIT);
  if (Number.isNaN(maxAge))
    return [`evidence: AGENTS.md Limits has no "${LIMIT}" row`];
  const files = fs
    .readdirSync(specsDir)
    .filter((file) => file.endsWith(".md") && !NOT_SPECS.includes(file))
    .filter((file) => !LEGACY_NO_EVIDENCE.includes(file.slice(0, -3)));
  return files.sort().flatMap((file) => {
    const text = fs.readFileSync(path.join(specsDir, file), "utf8");
    return checkSpec(text, maxAge).map((m) => `${file.slice(0, -3)}: ${m}`);
  });
}

module.exports = { checkSpecEvidence, LEGACY_NO_EVIDENCE };
