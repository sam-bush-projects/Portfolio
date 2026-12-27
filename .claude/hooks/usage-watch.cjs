// usage-watch (UserPromptSubmit, PostToolUse: every tool).
// Near a usage limit, tells the model to write the handoff and end the session,
// once per session per window. A reminder, not a guard: any error is silent.
// Spec: docs/specs/usage-handoff.md
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { readInput, projectDir } = require("./lib/io.cjs");
const { usageFile, warnedFile, validWindows } = require("./lib/usage.cjs");

// Without a `Usage handoff threshold` row in AGENTS.md Limits.
const DEFAULT_THRESHOLD = 85;

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function readThreshold() {
  const agentsMd = fs.readFileSync(
    path.join(projectDir(), "AGENTS.md"),
    "utf8",
  );
  const row = agentsMd.match(/^\|\s*Usage handoff threshold\s*\|\s*(\d+)/m);
  return row ? Number(row[1]) : DEFAULT_THRESHOLD;
}

/**
 * Which windows each session was warned about: `{session: {window: resets_at}}`,
 * without the windows that have reset. `now` is in epoch seconds.
 */
function readWarned(now) {
  try {
    const sessions = Object.entries(readJson(warnedFile())).flatMap(
      ([id, windows]) => {
        const live = Object.entries(windows).filter(
          ([, resetsAt]) => resetsAt > now,
        );
        return live.length > 0 ? [[id, Object.fromEntries(live)]] : [];
      },
    );
    return Object.fromEntries(sessions);
  } catch {
    return {};
  }
}

function message(window) {
  const resets = new Date(window.resets_at * 1000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
  return (
    `usage-watch: ${window.name} limit at ${Math.round(window.used_percentage)}% (resets ${resets} UTC). ` +
    "Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), " +
    "tell the human, and end the session. Commit and push only as AGENTS.md Boundaries allow."
  );
}

try {
  const { session_id, agent_id, hook_event_name } = readInput();
  // A subagent can't hand off, and would use up the session's warning.
  if (session_id && !agent_id) {
    const now = Date.now() / 1000;
    const threshold = readThreshold();
    const warned = readWarned(now);
    const seen = warned[session_id] ?? {};
    const due = validWindows(readJson(usageFile())).filter(
      (w) =>
        w.resets_at > now &&
        w.used_percentage >= threshold &&
        seen[w.key] !== w.resets_at,
    );
    if (due.length > 0) {
      for (const w of due) seen[w.key] = w.resets_at;
      fs.writeFileSync(
        warnedFile(),
        JSON.stringify({ ...warned, [session_id]: seen }),
      );
      const output = {
        hookEventName: hook_event_name,
        additionalContext: due.map(message).join("\n"),
      };
      process.stdout.write(
        `${JSON.stringify({ hookSpecificOutput: output })}\n`,
      );
    }
  }
} catch {
  // Fails open.
}
