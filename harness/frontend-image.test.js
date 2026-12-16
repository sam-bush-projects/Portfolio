const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { readText, exists } = require("./helpers");

/**
 * Split a Dockerfile into stages. Each stage is { from, lines }, where `from`
 * is the FROM line and `lines` are the instruction lines that follow it.
 * Comments and blank lines are dropped; `\` continuations are joined.
 */
function dockerStages(text) {
  const joined = text.replace(/\\\r?\n/g, " ");
  const lines = joined
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const stages = [];
  for (const line of lines) {
    if (/^FROM\s/i.test(line)) stages.push({ from: line, lines: [] });
    else if (stages.length) stages.at(-1).lines.push(line);
  }
  return stages;
}

describe("frontend-image", () => {
  const stages = () => dockerStages(readText("Dockerfile.front"));

  it("AC-1: Dockerfile.front has a node:26-alpine build stage that installs and builds the frontend", () => {
    const build = stages().find((stage) =>
      /^FROM\s+node:26-alpine\s+AS\s+build$/i.test(stage.from),
    );
    assert.ok(build, "expected a `FROM node:26-alpine AS build` stage");
    const runs = build.lines.filter((line) => /^RUN\s/i.test(line));
    assert.ok(
      runs.some((line) => /\bnpm ci\b/.test(line)),
      "build stage should run npm ci",
    );
    assert.ok(
      runs.some((line) => /\bnpm run build --workspace frontend\b/.test(line)),
      "build stage should run npm run build --workspace frontend",
    );
  });

  it("AC-2: the final stage is nginx:alpine, copies only dist from the build stage, and no frontend source", () => {
    const all = stages();
    const final = all.at(-1);
    assert.match(final.from, /^FROM\s+nginx:alpine$/i);
    const copies = final.lines.filter((line) => /^COPY\s/i.test(line));
    assert.ok(
      copies.some((line) =>
        /^COPY\s+--from=build\s+\/app\/frontend\/dist\/?\s+\/usr\/share\/nginx\/html\/?$/i.test(
          line,
        ),
      ),
      "final stage should copy /app/frontend/dist from build to /usr/share/nginx/html",
    );
    for (const line of copies) {
      if (/--from=/i.test(line)) continue;
      assert.doesNotMatch(
        line,
        /\s\.?\/?frontend\b/,
        `final stage copies frontend source from the build context: ${line}`,
      );
    }
  });

  it("AC-5: the root .dockerignore keeps dependencies, builds, git and env files out", () => {
    assert.ok(exists(".dockerignore"), "expected a root .dockerignore");
    const entries = readText(".dockerignore")
      .split(/\r?\n/)
      .map((line) => line.trim());
    for (const entry of [
      "**/node_modules",
      "**/dist",
      ".git",
      "**/.env",
      "**/.env.*",
    ]) {
      assert.ok(entries.includes(entry), `.dockerignore should list ${entry}`);
    }
  });
});
