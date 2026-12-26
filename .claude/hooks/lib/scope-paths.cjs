// The paths the subagents' edit limits are made of, shared by the agent-scope
// hook and scripts/refactor-check.mjs so they can't drift apart. Paths are
// relative to the repo root, with forward slashes.
"use strict";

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
const isSpec = (rel) => SPECS.test(rel);
const isRefactorProtected = (rel) =>
  isTest(rel) || isSpec(rel) || REFACTOR_PATHS.some((re) => re.test(rel));

module.exports = { isTest, isSpec, isRefactorProtected };
