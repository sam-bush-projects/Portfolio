// Checks each spec's `## Slices` table against the limits in AGENTS.md.
// See Slice rules in docs/specs/README.md.
const fs = require("node:fs");
const path = require("node:path");
const { section, table } = require("./helpers");

// Exempt: every spec on master when slicing was added, plus public-cutover
// (open in PR 197 at the time).
const LEGACY_UNSLICED = [
  "agent-commits",
  "backend-image",
  "compose-restart",
  "connected-tools",
  "fast-feedback",
  "frontend-image",
  "guardrails",
  "hooks",
  "image-pipeline",
  "k8s-deploy",
  "lan-address",
  "learning-loop",
  "pr-hygiene",
  "pr-loop",
  "pre-push-review",
  "project-memory",
  "public-cutover",
  "skills",
  "specs-first",
  "subagents",
  "test-pyramid",
];

const NOT_SPECS = ["README.md", "_template.md"];
const LIMITS = ["Core lines per slice", "Acceptance criteria per slice"];

/** Returns one message per problem; empty means every spec is sliced well. */
function checkSpecSlices(specsDir, agentsMd) {
  const rows = table(section(agentsMd, "Limits") ?? "");
  const values = LIMITS.map((name) =>
    Number.parseInt(rows.find((row) => row.Limit === name)?.Value, 10),
  );
  const missing = LIMITS.filter((_, i) => Number.isNaN(values[i])).map(
    (name) => `AGENTS.md: Limits has no "${name}" row`,
  );
  if (missing.length > 0) return missing;
  const [maxLines, maxCriteria] = values;

  const files = fs
    .readdirSync(specsDir)
    .filter((file) => file.endsWith(".md") && !NOT_SPECS.includes(file))
    .filter((file) => !LEGACY_UNSLICED.includes(file.slice(0, -3)));
  return files.sort().flatMap((file) => {
    const text = fs.readFileSync(path.join(specsDir, file), "utf8");
    return checkSpec(text, maxLines, maxCriteria).map((m) => `${file}: ${m}`);
  });
}

function checkSpec(text, maxLines, maxCriteria) {
  const slices = table(section(text, "Slices") ?? "");
  if (slices.length === 0) return ["no Slices table"];
  // Struck-through criteria start with `- ~~`, so they don't match.
  const criteria = [
    ...(section(text, "Acceptance criteria") ?? "").matchAll(
      /^- \*\*(AC-\d+)\b/gm,
    ),
  ].map((match) => match[1]);
  const errors = [];
  const listed = [];
  slices.forEach((slice, index) => {
    const name = `slice ${slice["#"]}`;
    const acs = (slice.ACs ?? "").match(/AC-\d+/g) ?? [];
    listed.push(...acs);
    for (const ac of acs.filter((id) => !criteria.includes(id)))
      errors.push(`${name}: unknown criterion ${ac}`);
    if (acs.length > maxCriteria)
      errors.push(`${name}: ${acs.length} criteria (limit ${maxCriteria})`);
    const estimate = slice["Est. core lines"] ?? "";
    if (!/^\d+$/.test(estimate) || Number(estimate) > maxLines)
      errors.push(`${name}: ${estimate} core lines (limit ${maxLines})`);
    const ships = slice["What ships"] ?? "";
    if (index === 0 && !ships.startsWith("Walking skeleton:"))
      errors.push(
        `${name}: What ships does not start with "Walking skeleton:"`,
      );
  });
  for (const ac of criteria) {
    const count = listed.filter((id) => id === ac).length;
    if (count === 0) errors.push(`${ac} is in no slice`);
    if (count > 1) errors.push(`${ac} is in more than one slice`);
  }
  return errors;
}

module.exports = { checkSpecSlices, LEGACY_UNSLICED };
