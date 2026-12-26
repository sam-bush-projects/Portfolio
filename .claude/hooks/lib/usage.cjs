// What statusline.cjs and usage-watch.cjs share: the files and the usage
// windows. Spec: docs/specs/usage-handoff.md
"use strict";

const path = require("node:path");
const { projectDir } = require("./io.cjs");

const usageFile = () => path.join(projectDir(), ".claude", "usage.json");
const warnedFile = () =>
  path.join(projectDir(), ".claude", "usage-warned.json");

/** The `rate_limits` windows that are watched. */
const WINDOWS = [
  { key: "five_hour", name: "5-hour", short: "5h" },
  { key: "seven_day", name: "7-day", short: "7d" },
];

/**
 * The watched windows of `source` (`rate_limits`, or the saved usage file)
 * that have a finite percentage and reset time.
 */
function validWindows(source) {
  return WINDOWS.flatMap((window) => {
    const { used_percentage, resets_at } = source?.[window.key] ?? {};
    return Number.isFinite(used_percentage) && Number.isFinite(resets_at)
      ? [{ ...window, used_percentage, resets_at }]
      : [];
  });
}

module.exports = { usageFile, warnedFile, validWindows };
