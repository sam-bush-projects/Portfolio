// PreToolUse hook (Edit, MultiEdit, Write, NotebookEdit): enforce each project
// subagent's edit limits, from the hook input's agent_type.
//   planner, reviewer: no edits.
//   test-writer: tests and fixtures only.
//   implementer: anything but tests, fixtures and specs.
//   refactorer: as the implementer, and no package.json, package-lock.json or
//     backend/db/.
// The main session and other agents are left to the other guards.
// Fails closed: any internal error blocks the call (exit 2).
// Shell writes (Bash) are not covered; the reviewer's diff check is.
// Spec: docs/specs/guardrails.md, docs/specs/refactor-step.md
"use strict";

const path = require("node:path");
const { readInput, projectDir, deny, failClosed } = require("./lib/io.cjs");

const NAME = "agent-scope";

/** Tests and fixtures: what the test-writer may edit and the implementer may not. */
const TEST_PATHS = [
  /(^|\/)[^/]+\.test\.[^/]+$/,
  /(^|\/)[^/]+\.spec\.[^/]+$/,
  /^backend\/test-int\//,
  /^playwright\//,
  /^test-support\//,
];
const SPECS = /^docs\/specs\//;

/** Also closed to the refactorer: manifests, and SQL the check doesn't test. */
const REFACTOR_PATHS = [/(^|\/)package(-lock)?\.json$/, /^backend\/db\//];

const isTest = (rel) => TEST_PATHS.some((re) => re.test(rel));

const RULES = {
  planner: () => "planner is read-only and may not edit files",
  reviewer: () => "reviewer is read-only and may not edit files",
  "test-writer": (rel) =>
    isTest(rel) ? null : "test-writer may edit only tests and fixtures",
  implementer: (rel) =>
    isTest(rel) || SPECS.test(rel)
      ? "implementer may not edit tests, fixtures or specs"
      : null,
  refactorer: (rel) =>
    isTest(rel) || SPECS.test(rel) || REFACTOR_PATHS.some((re) => re.test(rel))
      ? "refactorer may not edit tests, fixtures, specs, package manifests or backend/db/"
      : null,
};

/** The path relative to the project, with forward slashes; null if outside. */
function relativePath(file, root) {
  const rel = path.relative(root, path.resolve(root, file));
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join("/");
}

function main() {
  const event = readInput();
  const agent = typeof event.agent_type === "string" ? event.agent_type : "";
  const rule = Object.hasOwn(RULES, agent) ? RULES[agent] : null;
  if (!rule) return; // main session or another agent

  const input = event.tool_input ?? {};
  const file = input.file_path ?? input.notebook_path;
  if (typeof file !== "string" || file === "") {
    deny(NAME, `${agent} edit has no file path`);
  }
  const rel = relativePath(file, projectDir());
  if (rel === null) {
    deny(NAME, `${agent} may not edit outside the project (${file})`);
  }
  const problem = rule(rel);
  if (problem) deny(NAME, `${problem} (${rel})`);
}

try {
  main();
} catch (error) {
  failClosed(NAME, error);
}
