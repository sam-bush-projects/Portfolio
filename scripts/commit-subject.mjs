// Checks the shape and length of a commit subject or a PR title:
// <type>[(<scope>)][!]: <summary>. Spec: docs/specs/commit-conventions.md
//
//   node scripts/commit-subject.mjs --file <path>    a commit message file
//   node scripts/commit-subject.mjs --title <text>   a PR title
//
// Exit 0: it passes. Exit 1: it breaks the rule. Exit 2: wrong arguments or
// an unreadable file.
import fs from "node:fs";

const TYPES =
  "feat fix docs chore refactor test ci build perf style revert".split(" ");
// Subjects git writes itself, allowed in commit messages only.
const FROM_GIT = /^(Merge |Revert "|Reapply "|fixup! |squash! |amend! )/;
const LIMITS = { "--file": 72, "--title": 100 };

// Why the subject breaks the rule, or null if it passes.
function problem(subject, limit) {
  if (!subject) return "no subject";
  const match = /^([A-Za-z]+)(?:\(([^)]*)\))?!?:(.*)$/s.exec(subject);
  if (!match)
    return "missing or malformed type prefix, expected <type>(<scope>): <summary>";
  const [, type, scope, rest] = match;
  if (!TYPES.includes(type)) {
    return `unknown type, expected one of ${TYPES.join(", ")}`;
  }
  if (scope !== undefined && !/^[a-z0-9-]+$/.test(scope)) {
    return 'scope must be lowercase letters, digits and "-"';
  }
  if (!rest.trim()) return "empty summary";
  if (!/^ \S/.test(rest)) return "expected one space after the colon";
  // Counted by code point, not by UTF-16 unit.
  if ([...subject].length > limit) return `over ${limit} characters`;
  return null;
}

// The first line of a message that isn't blank or a comment.
function subjectOf(message) {
  const line = message
    .split("\n")
    .find((text) => text.trim() && !text.startsWith("#"));
  return line?.trimEnd() ?? "";
}

function usage(reason) {
  console.error(
    `commit-subject: ${reason}; usage: commit-subject.mjs --file <path> | --title <text>`,
  );
  process.exitCode = 2;
}

function main([option, value, ...extra]) {
  if (
    !Object.hasOwn(LIMITS, option) ||
    value === undefined ||
    extra.length > 0
  ) {
    return usage("wrong arguments");
  }
  let subject = value;
  if (option === "--file") {
    try {
      subject = subjectOf(fs.readFileSync(value, "utf8"));
    } catch (error) {
      return usage(`can't read the file (${error.code})`);
    }
    if (FROM_GIT.test(subject)) return;
  }
  const reason = problem(subject, LIMITS[option]);
  if (!reason) return;
  // A control character must not split the report over several lines.
  const quoted = subject.replace(/[\p{Cc}\u2028\u2029]/gu, " ");
  console.error(`commit-subject: ${reason}: "${quoted}"`);
  process.exitCode = 1;
}

main(process.argv.slice(2));
