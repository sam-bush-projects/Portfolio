const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText } = require("./helpers");

const NAME = "VITE_GA_MEASUREMENT_ID";

/** Instructions of each stage, without comments, `\` continuations joined. */
function dockerStages(text) {
  const lines = text
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n")
    .replace(/\\\n/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const stages = [];
  for (const line of lines) {
    if (/^FROM\s/i.test(line)) stages.push({ from: line, lines: [] });
    else if (stages.length) stages.at(-1).lines.push(line);
  }
  return stages;
}

/** Whether an ENV or ARG line names the variable. */
const declares = (line) =>
  /^(ENV|ARG)\s/i.test(line) && new RegExp(`\\s${NAME}(=|\\s|$)`).test(line);

/** The value an ENV line gives the variable: `NAME=value` or `NAME value`. */
function envValue(line) {
  if (!/^ENV\s/i.test(line)) return undefined;
  const match =
    line.match(new RegExp(`\\s${NAME}=("[^"]*"|'[^']*'|\\S*)`)) ??
    line.match(new RegExp(`^ENV\\s+${NAME}\\s+(.+)$`, "i"));
  return match?.[1].replace(/^(["'])(.*)\1$/, "$2");
}

describe("analytics-consent", () => {
  it("AC-10: the build stage of Dockerfile.front sets the measurement ID before the frontend build", () => {
    const stages = dockerStages(readText("Dockerfile.front"));
    const build = stages.find((stage) => /\sAS\s+build$/i.test(stage.from));
    assert.ok(build, "expected a stage named build");
    const buildRun = build.lines.findIndex((line) =>
      /^RUN\s.*\bnpm run build --workspace frontend\b/i.test(line),
    );
    assert.notEqual(buildRun, -1, "expected the build stage to build frontend");

    const settings = build.lines.filter(declares);
    assert.equal(
      settings.length,
      1,
      `the build stage should set ${NAME} once, with ENV`,
    );
    assert.match(
      envValue(settings[0]) ?? "",
      /^G-[A-Z0-9]+$/,
      `${NAME} should be a measurement ID set with ENV: ${settings[0]}`,
    );
    assert.ok(
      build.lines.indexOf(settings[0]) < buildRun,
      `${NAME} should be set before the RUN that builds the frontend`,
    );

    for (const stage of stages) {
      if (stage === build) continue;
      assert.deepEqual(
        stage.lines.filter(declares),
        [],
        `only the build stage should set ${NAME}: ${stage.from}`,
      );
    }
  });
});
