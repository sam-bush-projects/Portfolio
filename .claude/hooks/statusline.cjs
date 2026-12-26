// The project status line (not a hook). Claude Code gives `rate_limits` only to
// the status line, so this saves the windows to .claude/usage.json for
// usage-watch and prints them. Always exits 0: it never fails the status line.
// Spec: docs/specs/usage-handoff.md
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { readInput } = require("./lib/io.cjs");
const { usageFile, validWindows } = require("./lib/usage.cjs");

try {
  const input = readInput();
  const windows = validWindows(input.rate_limits);
  if (windows.length > 0) {
    const saved = { at: Math.floor(Date.now() / 1000) };
    for (const { key, used_percentage, resets_at } of windows) {
      saved[key] = { used_percentage, resets_at };
    }
    try {
      fs.mkdirSync(path.dirname(usageFile()), { recursive: true });
      fs.writeFileSync(usageFile(), JSON.stringify(saved));
    } catch {
      // The line is still printed.
    }
  }
  const parts = windows.map(
    (w) => `${w.short} ${Math.round(w.used_percentage)}%`,
  );
  process.stdout.write(`${[input.model.display_name, ...parts].join(" · ")}\n`);
} catch {
  // Bad input: print nothing.
}
