const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  readText,
  readJson,
  exists,
  frontmatter,
  section,
  table,
} = require("./helpers");

const MCP = ".mcp.json";
const GITHUB_URL = "https://api.githubcopilot.com/mcp/readonly";
const GITHUB_TOOLSETS = new Set([
  "repos",
  "issues",
  "pull_requests",
  "actions",
]);
const TOKEN_SETUP = "read -rs GITHUB_MCP_TOKEN && export GITHUB_MCP_TOKEN";
const PLAYWRIGHT_FORBIDDEN = [
  "--user-data-dir",
  "--allow-unrestricted-file-access",
  "--cdp-endpoint",
  "--extension",
];

function servers() {
  assert.ok(exists(MCP), `${MCP} is missing`);
  return readJson(MCP).mcpServers ?? {};
}

/** The value of a `--name=value` or `--name value` argument, or undefined. */
function argValue(args, name) {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === name) return args[i + 1];
    if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
  }
  return undefined;
}

describe("connected-tools", () => {
  it("AC-1: .mcp.json defines exactly the github and playwright servers", () => {
    assert.deepEqual(Object.keys(servers()).sort(), ["github", "playwright"]);
  });

  it("AC-2: the github server is read-only, limited to four toolsets, token from the environment", () => {
    const github = servers().github;
    assert.ok(github, "github server is missing");
    assert.equal(github.type, "http");
    assert.equal(github.url, GITHUB_URL);
    const headers = github.headers ?? {};
    assert.equal(
      headers["X-MCP-Readonly"],
      "true",
      "X-MCP-Readonly must be true",
    );
    const toolsets = String(headers["X-MCP-Toolsets"] ?? "")
      .split(",")
      .map((t) => t.trim());
    assert.ok(
      toolsets.length > 0 && toolsets[0] !== "",
      "X-MCP-Toolsets is empty",
    );
    for (const toolset of toolsets) {
      assert.ok(
        GITHUB_TOOLSETS.has(toolset),
        `toolset "${toolset}" is not allowed`,
      );
    }
    assert.equal(headers.Authorization, "Bearer ${GITHUB_MCP_TOKEN}");
  });

  it("AC-3: the playwright server is pinned, headless, isolated and loopback-only", () => {
    const playwright = servers().playwright;
    assert.ok(playwright, "playwright server is missing");
    assert.equal(playwright.command, "npx");
    const args = playwright.args ?? [];
    const pkg = args.find((a) => a.startsWith("@playwright/mcp"));
    assert.ok(pkg, "args must name @playwright/mcp");
    assert.match(
      pkg,
      /^@playwright\/mcp@\d+\.\d+\.\d+$/,
      `${pkg} must pin an exact version`,
    );
    assert.ok(args.includes("--headless"), "--headless is missing");
    assert.ok(args.includes("--isolated"), "--isolated is missing");
    for (const flag of PLAYWRIGHT_FORBIDDEN) {
      assert.ok(
        !args.some((a) => a === flag || a.startsWith(`${flag}=`)),
        `${flag} is not allowed`,
      );
    }
    const origins = String(argValue(args, "--allowed-origins") ?? "")
      .split(";")
      .filter(Boolean);
    assert.ok(origins.length > 0, "--allowed-origins is missing or empty");
    for (const origin of origins) {
      assert.match(
        origin,
        /^http:\/\/(localhost|127\.0\.0\.1):\d+$/,
        `origin ${origin} is not a loopback http origin`,
      );
    }
  });

  it("AC-4: .mcp.json holds no literal credential", () => {
    const text = readText(MCP);
    assert.doesNotMatch(text, /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{10,}/);
    assert.doesNotMatch(text, /github_pat_[A-Za-z0-9_]{10,}/);
    for (const m of text.matchAll(/Bearer\s+([^"\s]*)/g)) {
      assert.match(
        m[1],
        /^\$\{[A-Z_][A-Z0-9_]*\}$/,
        `Bearer must use a \${VAR}`,
      );
    }
    assert.doesNotMatch(text, /password=/i);
  });

  it("AC-5: AGENTS.md documents the servers, docs/setup.md the token setup", () => {
    const connected = section(readText("AGENTS.md"), "Connected tools") ?? "";
    assert.match(connected, /`github`/);
    assert.match(connected, /`playwright`/);
    assert.ok(
      readText("docs/setup.md").includes(TOKEN_SETUP),
      `docs/setup.md must give: ${TOKEN_SETUP}`,
    );
    assert.match(connected, /writes stay with `gh`/i);
    assert.doesNotMatch(connected, /Planned/);
  });

  it("AC-7: hooks is implemented with AC-11 recorded", () => {
    const text = readText("docs/specs/hooks.md");
    assert.equal(frontmatter(text).status, "implemented");
    const row = table(section(text, "Results") ?? "").find((r) =>
      /AC-11/.test(r.AC ?? ""),
    );
    assert.ok(row, "hooks Results has no AC-11 row");
    assert.match(row.Result, /✅/);
  });
});
