// Shared input/output for the Claude Code hooks. Spec: docs/specs/hooks.md
"use strict";

const fs = require("node:fs");
const path = require("node:path");

/** The hook's JSON input from stdin. Throws on anything that isn't an object. */
function readInput() {
  const text = fs.readFileSync(0, "utf8");
  const event = JSON.parse(text);
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new TypeError("hook input must be a JSON object");
  }
  return event;
}

/** The repo root: CLAUDE_PROJECT_DIR, or two folders above this file. */
function projectDir() {
  return path.resolve(
    process.env.CLAUDE_PROJECT_DIR || path.join(__dirname, "..", "..", ".."),
  );
}

/** Deny the tool call: Claude Code shows stderr to the agent on exit 2. */
function deny(name, message) {
  process.stderr.write(`${name}: ${message}\n`);
  process.exit(2);
}

/** Block on any internal error, so a broken guard never lets a call through. */
function failClosed(name, error) {
  process.stderr.write(
    `${name}: internal error, blocking (fail closed): ${error?.message ?? error}\n`,
  );
  process.exit(2);
}

/** Tell the user something without blocking: JSON systemMessage, exit 0. */
function warn(message) {
  process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
  process.exit(0);
}

module.exports = { readInput, projectDir, deny, failClosed, warn };
