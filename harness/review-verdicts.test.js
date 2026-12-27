const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  exists,
  repoRoot,
  readText,
  readJson,
  readYaml,
  section,
} = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const script = path.join(repoRoot, "scripts/review-verdicts.mjs");
const LIST = ".github/security-paths.txt";
const PATTERNS = "# sensitive\n\nscripts/**\n**/auth/**\nsecret/**\n";
const required = (paths) =>
  `review-verdicts: security review required: ${paths}\n`;
const NOT_NEEDED = "review-verdicts: security review not needed\n";

const temps = [];
after(() =>
  temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

// A repo on branch `work`, whose base commit is `master` and `origin/master`.
function repo(list = PATTERNS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-verdicts-"));
  temps.push(dir);
  const options = { cwd: dir, env: cleanEnv(), encoding: "utf8" };
  const git = (...args) => execFileSync("git", args, options);
  const commit = (files = {}) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", "change");
  };
  git("init", "-q", "-b", "master");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  commit({ "scripts/tool.mjs": "tool\n", ...(list && { [LIST]: list }) });
  git("update-ref", "refs/remotes/origin/master", "HEAD");
  git("switch", "-q", "--no-track", "-c", "work");
  const run = (...args) => {
    assert.ok(fs.existsSync(script), "scripts/review-verdicts.mjs is missing");
    return spawnSync(process.execPath, [script, ...args], options);
  };
  return { dir, git, commit, run };
}

function assertAnswer({ status, stdout, stderr }, expected) {
  assert.equal(stdout, expected, stderr);
  assert.equal(status, 0);
}

const changes = {
  "a listed path": [
    (r) => r.commit({ "src/auth/login.ts": "x\n" }),
    required("src/auth/login.ts"),
  ],
  "a dot-named folder under a ** glob": [
    (r) => r.commit({ "src/auth/.well-known/x.ts": "x\n" }),
    required("src/auth/.well-known/x.ts"),
  ],
  "a rename out of a listed path": [
    (r) => {
      fs.mkdirSync(path.join(r.dir, "lib"));
      r.git("mv", "scripts/tool.mjs", "lib/tool.mjs");
      r.commit();
    },
    required("scripts/tool.mjs"),
  ],
  "only other files": [(r) => r.commit({ "src/a.ts": "x\n" }), NOT_NEEDED],
  "only Markdown and tests": [
    (r) =>
      r.commit({
        "scripts/README.md": "x\n",
        "src/auth/login.test.ts": "x\n",
        "src/auth/login.spec.ts": "x\n",
      }),
    NOT_NEEDED,
  ],
  "a listed path changed on master only, after the branch point": [
    (r) => {
      r.commit({ "src/a.ts": "x\n" });
      r.git("switch", "-q", "master");
      r.commit({ "scripts/later.mjs": "x\n" });
      r.git("update-ref", "refs/remotes/origin/master", "HEAD");
      r.git("switch", "-q", "work");
    },
    NOT_NEEDED,
  ],
};

const errors = {
  "a missing list": [
    (r) => {
      r.git("rm", "-q", LIST);
      r.commit();
    },
  ],
  "a list with only comments": [
    (r) => r.commit({ [LIST]: "# nothing\n\n# here\n" }),
  ],
  "an unknown base": [
    (r) => r.commit({ "src/a.ts": "x\n" }),
    ["--base", "no-such-ref"],
  ],
};

const words = (text) => text.trim().split(/\s+/);
const paths = {
  true: words(`
    .github/workflows/check.yml .github/workflows/x.test.yml
    .github/rulesets/master.json .claude/hooks/merge-guard.cjs
    .githooks/pre-commit scripts/push-merge.sh backend/createApp.js
    backend/db/seed.sql k8s-admin/github-deploy.yaml
    nginx/templates/default.conf.template Dockerfile.front compose.smoke.yml
  `),
  false: words(`
    docs/specs/README.md backend/test/app.test.js
    frontend/src/components/Blog.tsx harness/helpers.js
  `),
};

// By the repo's own list.
async function isSensitive(file) {
  const url = pathToFileURL(path.join(repoRoot, "scripts/security-paths.mjs"));
  const { parsePatterns, sensitivePaths } = await import(url.href);
  return sensitivePaths([file], parsePatterns(readText(LIST))).length === 1;
}

const stepsOf = (file) => section(readText(file), "Steps") ?? "";
// One numbered step, with its indented sub-bullets.
const numbered = (text) => text.split(/^(?=\d+\. )/m);
const openPrStep = (n) =>
  numbered(stepsOf(".claude/skills/open-pr/SKILL.md")).find((s) =>
    s.startsWith(`${n}. `),
  ) ?? "";
const sentences = (text) => text.split(/(?<=\.)\s+|\n/);

// `--check` on a branch that changes `files`; without `text`, PR_BODY is unset.
function check(text, files = ["src/a.ts"], args = []) {
  const { dir, commit } = repo();
  commit(Object.fromEntries(files.map((file) => [file, "x\n"])));
  const env = cleanEnv();
  delete env.PR_BODY;
  if (text !== undefined) env.PR_BODY = text;
  const options = { cwd: dir, env, encoding: "utf8" };
  const argv = [script, "--check", ...args];
  const r = spawnSync(process.execPath, argv, options);
  const output = `${r.stdout}${r.stderr}`;
  return { ...r, output, lines: output.split("\n").filter(Boolean) };
}

// Exit 1 with one line per problem, each naming its review.
function assertProblems({ status, output, lines }, expected) {
  assert.equal(status, 1, output);
  assert.equal(lines.length, expected.length, output);
  for (const line of lines) assert.match(line, /^review-verdicts: /);
  for (const name of expected)
    assert.ok(
      lines.some((line) => name.test(line)),
      `${name}\n${output}`,
    );
  assert.ok(!output.includes("MARKER"), `quotes the description: ${output}`);
}

const REVIEWER = "Reviewer (in session): ";
const SECURITY = "Security review: ";
const REV = /reviewer/i;
const SEC = /security review/i;
const BOTH = [REV, SEC];
const PASS = [`- ${REVIEWER}pass, round 1 of 2`, `- ${SECURITY}pass`];
const BLOCKED = `- ${REVIEWER}blocked MARKER`;
// A description whose Commands run section holds these lines.
const cmds = (...lines) =>
  ["## Commands run", "", ...lines, "", "## Risks", "", "None"].join("\n");
const body = (reviewer = "pass, round 1 of 2", security = "not needed") =>
  cmds(`- ${REVIEWER}${reviewer}`, `- ${SECURITY}${security}`);
const notRun = body("not run: only docs changed");
const docsOnly = ["docs/a.md", "docs/specs/b.md"];

const passing = {
  "both lines pass": [body()],
  "text follows the verdicts": [body("pass, round 2 of 2. More", "pass.")],
  "the description has CRLF line ends": [body().replaceAll("\n", "\r\n")],
  "only docs Markdown changed, review not run": [notRun, docsOnly],
  "another section has a review line": [`${body()}\n${BLOCKED}`],
  "a comment has a second line": [cmds(...PASS, "<!--", BLOCKED, "-->")],
  "a code block has a # comment": [cmds("```sh", "# check", "```", ...PASS)],
  "a ~~~ block has a second line": [
    cmds("~~~", "```", BLOCKED, "~~~", ...PASS),
  ],
  "a longer fence has a second line": [
    cmds("````", "```", BLOCKED, "````", ...PASS),
  ],
  "a fence after a bullet has a second line": [
    cmds("- ```", `  ${BLOCKED}`, "  ```", ...PASS),
  ],
  "a code block has an unclosed <!--": [cmds("```", "<!--", "```", ...PASS)],
  "a line opens with inline code": [cmds("```npm test``` passed", ...PASS)],
  "inline code has a <!--": [cmds("- Strips `<!--`", ...PASS)],
  "an unclosed fence ends with its bullet": [cmds("- ```", "  x", ...PASS)],
  "a verdict has an HTML tag": [body("pass, round 1 of 2. Fixed <details>")],
  "a comment follows each verdict": [
    cmds(...PASS.map((line) => `${line} <!-- <n> -->`)),
  ],
  "a list item's code block has a >": [
    cmds("- ```", "  > x", "  ```", ...PASS),
  ],
  "a tab-indented block has a second line": [
    cmds("-\t```", `\t${BLOCKED}`, "\t```", ...PASS),
  ],
  "a bulleted comment has a second line": [
    cmds("- <!--", `  ${BLOCKED}`, "  -->", ...PASS),
  ],
  "a verdict has the word NAME or FINDING": [
    body("pass, round 1 of 2. NAME is now FINDING_ID"),
  ],
  "a comment in a quote hides a second line": [
    cmds(...PASS, "", "> <!--", BLOCKED, "-->"),
  ],
  "a comment in a list item's quote hides a second line": [
    cmds(...PASS, "", "- > <!--", BLOCKED, "-->"),
  ],
  "a --!> ends a comment before the verdicts": [cmds("<!-- a --!>", ...PASS)],
  "a tag's title is left open below the verdicts": [
    cmds(...PASS, "", '<div title="', "", "x"),
  ],
  "a comment in <div align> hides a second line": [
    cmds(...PASS, "", '<div align="center">', "<!--", BLOCKED, "-->", "</div>"),
  ],
  "a verdict ends in the word FINDING": [body("pass. Renamed NAME to FINDING")],
};

const failing = {
  "an empty description": ["", BOTH],
  "the unfilled template": [readText(".github/pull_request_template.md"), BOTH],
  "no Reviewer line": [cmds(PASS[1]), [REV]],
  "no Security line": [cmds(PASS[0]), [SEC]],
  "a second Security line": [cmds(...PASS, PASS[1]), [SEC]],
  "lines only in a comment": [cmds("<!--", ...PASS, "-->"), BOTH],
  "lines only in a code block": [cmds("```", ...PASS, "```"), BOTH],
  "lines after an unclosed <!--": [cmds("<!--", ...PASS), BOTH],
  "lines in a comment on a bullet": [cmds("- <!--", ...PASS, "-->"), BOTH],
  "lines in a comment in a list item": [cmds("1. x", "   <!--", ...PASS), BOTH],
  "lines in a quoted comment": [
    cmds("> <!--", ...PASS.map((line) => `> ${line}`)),
    BOTH,
  ],
  "lines after an unclosed quoted <!--": [cmds("> <!--", ...PASS), BOTH],
  "lines after a quoted <!-- in a list item": [cmds("- > <!--", ...PASS), BOTH],
  "lines after 2. <!-- that starts a list": [
    cmds("x", "", "2. <!--", ...PASS),
    BOTH,
  ],
  "lines after 2. <!-- in a list": [cmds("1. x", "2. <!--", ...PASS), BOTH],
  "lines after 2. <!-- under a rule": [cmds("---", "2. <!--", ...PASS), BOTH],
  "lines after 1. <!-- under a paragraph": [
    cmds("x", "1. <!--", ...PASS),
    BOTH,
  ],
  "lines after <!-- on a nested bullet": [
    cmds("- x", "    - <!--", ...PASS),
    BOTH,
  ],
  "lines after a bullet, four spaces, <!--": [cmds("-    <!--", ...PASS), BOTH],
  "lines in a code block after a blank line in <div>": [
    cmds("<div>", "", "```", ...PASS),
    BOTH,
  ],
  "lines in a code block after <pre> ends": [
    cmds("<pre>", "</pre>", "```", ...PASS),
    BOTH,
  ],
  "lines in a code block after <b> in a paragraph": [
    cmds("", "x", "<b>", "```", ...PASS),
    BOTH,
  ],
  "lines after an unclosed <!-- in <details>": [
    cmds("<details>", "<!--", "", ...PASS),
    BOTH,
  ],
  "lines in a comment in <div align>": [
    cmds('<div align="center">', "<!--", ...PASS, "-->", "</div>"),
    BOTH,
  ],
  "lines in a comment after an apostrophe in <details>": [
    cmds("<details>", "<summary>Sam's</summary>", "<!--", ...PASS, "-->"),
    BOTH,
  ],
  "lines in a comment after a tag with odd quotes": [
    cmds("<div a=b\" c'>", "<!--", ...PASS, "-->"),
    BOTH,
  ],
  "lines after a > in a comment in <div>": [
    cmds("<div>", "<!-- >", ...PASS),
    BOTH,
  ],
  "lines in a comment that starts with !>": [
    cmds("<!--!>", ...PASS, "-->"),
    BOTH,
  ],
  "lines after a --> that is text, as the comment outlived <details>": [
    cmds("<details>", "<!--", "", "x -->", "", ...PASS),
    BOTH,
  ],
  "lines after a tag and a --> that is text, as the comment outlived <details>":
    [cmds("<details>", "<!--", "", "<b>x</b> y -->", "", ...PASS), BOTH],
  "lines after a --> that is text, as the comment outlived its bullet": [
    cmds("- <!--", "", "x --!>", "", ...PASS),
    BOTH,
  ],
  "lines after a --> in code, as the comment outlived <details>": [
    cmds("<details>", "<!--", "", "```", "<b> -->", "```", ...PASS),
    BOTH,
  ],
  "lines in a comment after a title left open": [
    cmds('<div title="', "", "x", "", "<!--", ...PASS, "-->"),
    BOTH,
  ],
  "lines in <!X": [cmds("<!X", "", ...PASS), BOTH],
  "lines in a tag that stays open": [cmds("<div", ...PASS), BOTH],
  "lines after an empty bullet's <!--": [cmds("-", "  <!--", ...PASS), BOTH],
  "lines after a nine-digit mark's <!--": [
    cmds("123456789. <!--", ...PASS),
    BOTH,
  ],
  "lines outside Commands run": [["## Risks", "", ...PASS].join("\n"), BOTH],
  "a second line amid inline <!-- -->": [
    cmds(...PASS, "- Strips `<!--`", BLOCKED, "- and `-->`"),
    [REV],
  ],
  "blocked verdicts": [body("blocked MARKER", "blocked MARKER"), BOTH],
  "words that only start with pass": [body("passed", "passing"), BOTH],
  "an unfilled round": [body("pass, round <n> of 2"), [REV]],
  "a reworded round placeholder": [body("pass, round <x> of 2"), [REV]],
  "the template's choices, uncommented": [
    body("pass", "pass, not needed, or accepted by <name>: <finding>"),
    [SEC],
  ],
  "open-pr's choices, unfilled": [
    body('"pass, round <n> of 2"', "not needed, or accepted by NAME: FINDING"),
    BOTH,
  ],
  "a security review not run": [body("pass", "not run: MARKER"), [SEC]],
  "not run with no reason": [body("not run:"), [REV], docsOnly],
  "not run with the placeholder": [body("not run: <reason>"), [REV], docsOnly],
  "not run with a reworded placeholder": [
    body("not run: <why>"),
    [REV],
    docsOnly,
  ],
  "not run with a quoted placeholder": [
    body("not run: `<why>`"),
    [REV],
    docsOnly,
  ],
  "not run with code changed": [notRun, [REV], ["docs/a.md", "src/a.ts"]],
  "not run with Markdown outside docs/": [notRun, [REV], ["README.md"]],
  "not run with other files in docs/": [notRun, [REV], ["docs/a.json"]],
};
const bold = "- **Reviewer (in session):** ";
const starts = ["- ", "* ", "+ ", "1. ", "1) ", "", "  - ", "    * "];
for (const start of [...starts.map((s) => s + REVIEWER), bold])
  failing[`a second line "${start}"`] = [
    cmds(...PASS, `${start}blocked MARKER`),
    [REV],
  ];

// Each looks like it hides the lines after it, but GitHub shows them.
const notHiding = {
  "a list item's indented unclosed fence": ["- x", "", "  ```", "  x"],
  "a list item's code block with a >": ["- ```", "  > x", "  ```"],
  "a quote's unclosed fence": ["> ```", "> x"],
  "a fence indented like code": ["x", "    ```"],
  "a code block with an indented fence": ["```", "    ```", "```"],
  "a fence that follows a comment's end": ["<!-- a", "--> ```"],
  "an empty comment": ["<!-->"],
  "a comment indented like code": ["", "x", "", "    <!--"],
  "2. <!-- under a paragraph": ["", "x", "2. <!--"],
  "2. <!-- under a list item's paragraph": ["- x", "  2. <!--"],
  "a bullet indented like code with <!--": ["", "x", "", "    - <!--"],
  "a bullet, five spaces and <!--": ["-     <!--"],
  "a ten-digit mark and <!--": ["", "1234567890. <!--"],
  "a list item that ends a comment, then a fence": [
    "- <!--",
    "- <!-- a -->",
    "  ```",
  ],
  "a quote's code block in a list item": ["- > ```", "  > x"],
  "an indented fence after a quote that ends a list": [
    "- x",
    "> y",
    "",
    "  ```",
    "  ```",
  ],
  "an unclosed fence under an empty bullet": ["-", "  ```"],
  "2. and a fence under a paragraph": ["", "x", "2. ```"],
  "an empty bullet, a blank line and an indented <!--": ["-", "", "    <!--"],
  "an empty bullet, a blank line and an indented fence": [
    "-",
    "",
    "  ```",
    "```",
  ],
  "a quoted empty bullet, a blank line and <!--": ["> -", ">", ">     <!--"],
  "a fence right under <div>": ["<div>", "```"],
  "a fence right under </DIV>": ["</DIV>", "```"],
  "a fence in <details> with a summary": [
    "<details><summary>x</summary>",
    "```",
  ],
  "a fence after a blank line in <pre>": ["<pre>", "", "```"],
  "a fence after a blank line in <?": ["<? >", "", "```"],
  "a fence after a blank line in <![CDATA[": ["<![CDATA[ >", "", "```"],
  "a fence right under another tag on its own line": [
    "",
    '<a href="x" id=y>',
    "```",
  ],
  "a fence right under a tag that ends a quote": ["> x", "<b>", "```"],
  "an inline <!-- under <search> in a paragraph": [
    "",
    "x",
    "<search>",
    "x <!--",
  ],
  "an empty bullet, a line of spaces and a fence": ["-", "  ", "  ```"],
  "an empty 1., a line of spaces and a fence": ["1.", "   ", "   ```"],
  "an empty bullet, two lines of spaces and a fence": [
    "-",
    "  ",
    "  ",
    "  ```",
  ],
  "a bullet with a no-break space and a fence": [
    "- \u00a0",
    "",
    "  ```",
    "```",
    "```",
  ],
  "<!-- in a tag's title": ['<div title="<!--">', "</div>", ""],
  "<!-- in a title with a >": ['<div title="> <!--">', "</div>", ""],
  "<!-- in a tag that spans lines": ["<div", 'title="<!--">', "</div>", ""],
  "<!-- in a title, closed later on the line": [
    '<div title="<!--">',
    "",
    "x -->",
    "",
  ],
  "<!-- in a tag after a comment": ["<!--", '--> <i title="<!--">', ""],
  "<!-- in a tag that follows a comment": [
    "<div>",
    "<!--",
    "--> <i",
    'title="<!--">',
    "",
  ],
  "a fence after a blank line in <![cdata[": ["<![cdata[ >", "", "```"],
  "<!-- in a tag that spans a blank line": ["<div", "", "<!-- >"],
  "<!-- in a title that spans a blank line": [
    '<div title="',
    "",
    '<p> <!-- ">',
    "",
  ],
  "<!-- in a tag after an odd quote": ['<div a=b" > <i t="> <!--">', ""],
  "<!-- in an end tag's title": ['</div title="<!--">', ""],
  "a tag left open in a list item, then <!-- in a tag": [
    "- <!X",
    '> <i t="> <!--">',
    "",
  ],
  "a title left open before a list": ['<div title="', "2. x", "</div>", ""],
  "a tag that GitHub shows as text": ["<title x"],
  "<!-- in <? ?>": ["<? <!-- ?>", ""],
  "<div and a no-break space": ["", "<div\u00a0>", "x <!--"],
  "<!x in lower case": ["", "<!x", "x <!--"],
  "a comment that --!> ends": ["<!-- a --!>", ""],
  "a comment that --!> ends in <div>": ["<div>", "<!-- a", "--!>", ""],
  "a comment that --!> ends, then a fence": ["<!-- a --!>", "```"],
  "a comment mark and --!> with no -->": ["", "x <!-- a --!>"],
  "a comment that outlived <details>, then <div>": [
    "<details>",
    "<!--",
    "",
    "<div>",
    "-->",
  ],
  "a comment that outlived <details>, then --> in a tag": [
    "<details>",
    "<!--",
    "",
    'x <b title="-->">',
    "",
  ],
  "a comment that outlived <details>, then --> in a tag that spans lines": [
    "<details>",
    "<!--",
    "",
    'x <b title="',
    '-->">',
    "",
  ],
  "a comment that outlived <details>, then a second mark": [
    "<details>",
    "<!--",
    "",
    "x <!-- a --> <!--",
    "",
  ],
  "text like a heading right under <details>": ["<details>", "## Risks"],
  "a fence under a list item's unindented line": ["- x", "y", "  ```", "z"],
};

const WORKFLOW = ".github/workflows/review-verdicts.yml";
function workflow() {
  assert.ok(exists(WORKFLOW), `${WORKFLOW} is missing`);
  const doc = readYaml(WORKFLOW);
  const jobs = Object.values(doc.jobs);
  // Without the file's comments.
  const text = JSON.stringify(doc);
  return { doc, jobs, text, steps: jobs.flatMap((job) => job.steps) };
}

// A second line for one review, dressed in other Markdown.
const disguised = {
  "in a quote": (name) => `> - ${name}:`,
  "as a ticked checkbox": (name) => `- [x] ${name}:`,
  "as an empty checkbox": (name) => `- [ ] ${name}:`,
  "with ** around the name": (name) => `- **${name}**:`,
  "with __ around the name": (name) => `- __${name}__:`,
  "with <b> around the name": (name) => `<b>${name}</b>:`,
  "with <strong> around the line's start": (name) =>
    `- <strong>${name}:</strong>`,
  "with ~~ around the name": (name) => `- ~~${name}~~:`,
  "with ~~ before the name": (name) => `- ~~${name}:`,
  "in a lettered list": (name) => `a. ${name}:`,
  "in lower case": (name) => `- ${name.toLowerCase()}:`,
};

const GATE = "steps.gate.outputs.enabled == 'true'";
// The `ai-review` job's Review step, and the later step that reads its output.
function aiReview() {
  const doc = readYaml(".github/workflows/ai-review.yml");
  const { steps } = doc.jobs["ai-review"];
  const at = steps.findIndex((s) =>
    s.uses?.startsWith("anthropics/claude-code-action@"),
  );
  const review = steps[at];
  const output = `\${{ steps.${review.id}.outputs.structured_output }}`;
  const verdict = steps
    .slice(at + 1)
    .find((s) => Object.values(s.env ?? {}).includes(output));
  const [name] =
    Object.entries(verdict?.env ?? {}).find(([, v]) => v === output) ?? [];
  // Without the file's comments.
  return { steps, review, verdict, name, text: JSON.stringify(doc) };
}

describe("review-verdicts", () => {
  for (const [name, [change, expected]] of Object.entries(changes)) {
    it(`AC-1: ${name}; exit 0`, () => {
      const r = repo();
      change(r);
      // Once with the default base (origin/master), once with --base.
      assertAnswer(r.run(), expected);
      assertAnswer(r.run("--base", "master"), expected);
    });
  }

  it("AC-1: a list the base does not have yet is used; exit 0", () => {
    const r = repo(null);
    r.commit({ [LIST]: PATTERNS, "scripts/new.mjs": "x\n" });
    assertAnswer(r.run(), required("scripts/new.mjs"));
  });

  it("AC-2: a pattern the branch removes still requires the review", () => {
    const r = repo();
    r.commit({ [LIST]: "scripts/**\n", "secret/key.ts": "x\n" });
    assertAnswer(r.run(), required("secret/key.ts"));
  });

  it("AC-2: a pattern removed earlier still counts with a later --base", () => {
    const r = repo();
    r.commit({ [LIST]: "scripts/**\n" });
    r.commit({ "secret/key.ts": "x\n" });
    assertAnswer(r.run("--base", "HEAD~1"), required("secret/key.ts"));
  });

  for (const [name, [change, args = []]] of Object.entries(errors)) {
    it(`AC-2: ${name} gives one stderr line; exit 2`, () => {
      const r = repo();
      change(r);
      const { status, stdout, stderr } = r.run(...args);
      assert.match(stderr, /^review-verdicts: [^\n]+\n$/);
      assert.equal(stdout, "");
      assert.equal(status, 2);
    });
  }

  for (const [sensitive, list] of Object.entries(paths)) {
    for (const file of list) {
      it(`AC-3: ${file} is sensitive: ${sensitive}`, async () =>
        assert.equal(await isSensitive(file), sensitive === "true"));
    }
  }

  it("AC-4: open-pr step 7 runs both checks before the push", () => {
    const step = openPrStep(7);
    const at = [
      step.indexOf("npm run review:verdicts"),
      step.indexOf("/security-review"),
      step.lastIndexOf("git push -u origin <branch>"),
    ];
    assert.ok(!at.includes(-1), `step 7 lacks a command: ${at}`);
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
    );
  });

  it("AC-4: open-pr step 7 says who stops, accepts and what stays out", () => {
    const step = openPrStep(7);
    assert.ok(
      sentences(step).some(
        (s) => /HIGH (or|and) MEDIUM/.test(s) && /\bstop/i.test(s),
      ),
      "no stop on a HIGH or MEDIUM finding",
    );
    assert.match(step, /only the human[^.]*\baccept/i);
    assert.ok(
      sentences(step).some(
        (s) => /exploit/i.test(s) && /\b(no|not|never|without|out)\b/i.test(s),
      ),
      "exploit details are not kept out of the PR body",
    );
  });

  for (const n of [11, 13]) {
    it(`AC-4: open-pr step ${n} points to step 7`, () => {
      assert.match(openPrStep(n), /step 7\b/i);
    });
  }

  it("AC-4: the PR template has a Security review: line", () => {
    const template = readText(".github/pull_request_template.md");
    assert.match(section(template, "Commands run"), /^- Security review:/m);
  });

  it("AC-4: reviewer has the rate-limit check as blocking", () => {
    const rule =
      numbered(stepsOf(".claude/agents/reviewer.md")).find((s) =>
        /rate.limit/i.test(s),
      ) ?? "";
    for (const word of [
      /blocking/i,
      /public/i,
      /e-?mail/i,
      /sign(s|ing)?( someone)?[ -]in/i,
      /IPv6/,
    ]) {
      assert.match(rule, word);
    }
  });

  it("AC-4: add-endpoint asks for a rate limit", () => {
    assert.match(
      stepsOf(".claude/skills/add-endpoint/SKILL.md"),
      /rate.limit/i,
    );
  });

  it("AC-4: package.json has the review:verdicts script", () => {
    assert.equal(
      readJson("package.json").scripts["review:verdicts"],
      "node scripts/review-verdicts.mjs",
    );
  });

  for (const [name, [text, files]] of Object.entries(passing)) {
    it(`AC-6: exits 0 when ${name}`, () => {
      const r = check(text, files);
      assert.equal(r.status, 0, r.output);
    });
  }

  for (const [name, [text, expected, files]] of Object.entries(failing)) {
    it(`AC-6: exits 1 on ${name}`, () =>
      assertProblems(check(text, files), expected));
  }

  for (const [name, lines] of Object.entries(notHiding)) {
    it(`AC-6: exits 1 on a second line after ${name}`, () => {
      const r = check(cmds(...PASS, ...lines, BLOCKED));
      assertProblems(r, [/more than one "Reviewer/]);
    });
  }

  for (const second of [
    "- Secur**ity** review: blocked",
    "- Security re<b>view</b>: blocked",
    "- Security  review : blocked",
    "- Security review\\: blocked",
    "- <Security review: 2 blocked>",
    "- Security <?x?>review: blocked",
    "- Security <![CDATA[x]]>review: blocked",
    "- Security <!X y>review: blocked",
    "- Security <b a=x'>review</b>: blocked",
    "x \\<!-- Security review: blocked -->",
    'x <b title="<!--">Security review: blocked</b> -->',
    "- a <b && `c > <!-- d` Security review: blocked -->",
    "- if a <b, ` > <!-- ` Security review: blocked -->",
    'x <!-- <b a="--> ` "> <!-- ` Security review: blocked -->',
    "x <!-- ` --> `<!-- Security review: blocked -->`",
    "x <!-- a --!> Security review: blocked -->",
    "x <b `y> <!-- Security review: blocked -->`",
    "x </b `> <!-- Security review: blocked -->`",
    'x <b "`"> <!-- Security review: blocked -->`',
    "x <?`> <!-- Security review: blocked --> `",
    "x <!x `y> <!-- Security review: blocked --> `",
    "x <? <!-- ?> Security review: blocked -->",
    "x <!X <!-- > Security review: blocked -->",
    "x <![CDATA[ <!-- ]]> Security review: blocked -->",
    "x <!-- Security review: blocked --->",
    "x <!-- it`s --> `<!--` Security review: blocked and `-->`",
    'x <!-- <b a=" --> ` "> <!-- Security review: blocked -->`',
    "x <https://a.b/`c> `<!-- Security review: blocked -->`",
    "x <a`b@c.de> `<!-- Security review: blocked -->`",
    "x \\``<!-- Security review: blocked -->`",
    "- if a <b, Security review: blocked, c> d",
    "- `<T` Security review: blocked `>`",
  ]) {
    it(`AC-6: exits 1 on a second line written as "${second}"`, () =>
      assertProblems(check(cmds(...PASS, second)), [
        /more than one "Security/,
      ]));
  }

  for (const [name, text, args, named] of [
    ["no PR_BODY", undefined, [], /PR_BODY/],
    ["--base HEAD~1", "", ["--base", "HEAD~1"], /--check.*--base/],
    ["its default base", "", ["--base", "origin/master"], /--check.*--base/],
  ]) {
    it(`AC-6: --check with ${name} gives one stderr line; exit 2`, () => {
      const r = check(text, undefined, args);
      assert.equal(r.status, 2, r.output);
      assert.equal(r.stdout, "");
      assert.match(r.stderr, /^review-verdicts: [^\n]+\n$/);
      assert.match(r.stderr, named);
    });
  }

  const sensitive = ["scripts/new.mjs", "src/auth/login.ts"];
  it("AC-7: not needed on a sensitive change exits 1, naming the paths", () => {
    const r = check(body("pass", "not needed"), sensitive);
    assertProblems(r, [SEC]);
    for (const file of sensitive) assert.ok(r.output.includes(file), r.output);
  });

  for (const [verdict, status] of [
    ["pass", 0],
    ["accepted by Sam: the token is read-only", 0],
    ["accepted by", 1],
    ["accepted by Sam", 1],
    ["accepted by Sam:", 1],
    ["accepted by : the token is read-only", 1],
    ["accepted by <name>: the token is read-only", 1],
    ["accepted by Sam: <finding>", 1],
    ["accepted by NAME: FINDING", 1],
    ["accepted by Sam: FINDING", 1],
    ["accepted by NAME: the token is read-only", 1],
    ["accepted by  NAME: the token is read-only", 1],
    ["accepted by <human>: the token is read-only", 1],
    ["accepted by Sam: <why>", 1],
    ["accepted by Sam: the NAME constant is public", 0],
    ["accepted by Sam: ok, or <finding>", 1],
    ["accepted by `NAME`: the token is read-only", 1],
    ['accepted by "NAME": the token is read-only', 1],
    ["accepted by **NAME**: the token is read-only", 1],
    ["accepted by _NAME_: the token is read-only", 1],
    ["accepted by [NAME]: the token is read-only", 1],
    ["accepted by `<human>`: the token is read-only", 1],
    ["accepted by Sam: `FINDING`", 1],
    ["accepted by Sam: __FINDING__", 1],
    ["accepted by Sam: “<why>”.", 1],
    ["accepted by **Sam**: the `NAME` constant is public", 0],
    ["accepted by Sam: `<script>` is escaped", 0],
  ]) {
    it(`AC-7: "${verdict}" on a sensitive change exits ${status}`, () => {
      const r = check(body("pass", verdict), sensitive);
      if (status === 1) assertProblems(r, [SEC]);
      else assert.equal(r.status, 0, r.output);
    });
  }

  for (const file of ["frontend/package.json", ".npmrc"]) {
    it(`AC-7: ${file} is sensitive`, async () =>
      assert.equal(await isSensitive(file), true));
  }

  it("AC-8: the workflow runs on the five PR events, read-only, no secret", () => {
    const { doc, jobs, text } = workflow();
    assert.deepEqual(Object.keys(doc.on), ["pull_request"]);
    assert.deepEqual(Object.keys(doc.on.pull_request), ["types"]);
    assert.deepEqual(
      doc.on.pull_request.types.toSorted(),
      words("edited opened ready_for_review reopened synchronize"),
    );
    for (const job of jobs)
      assert.deepEqual(job.permissions ?? doc.permissions, {
        contents: "read",
      });
    assert.doesNotMatch(text, /secrets\b|github\.token/);
  });

  it("AC-8: the workflow passes the description only through env", () => {
    const { steps, text } = workflow();
    const step = steps.find((s) => s.run?.includes("--check"));
    assert.equal(step?.run.trim(), "node scripts/review-verdicts.mjs --check");
    assert.equal(step.env?.PR_BODY, "${{ github.event.pull_request.body }}");
    assert.equal(text.match(/pull_request\.body/g).length, 1);
    for (const { run = "" } of steps) assert.ok(!run.includes("${{"), run);
    const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    assert.equal(checkout?.with?.["fetch-depth"], 0);
    assert.equal(checkout.with["persist-credentials"], false);
  });

  it("AC-8: the workflow skips drafts, forks and Dependabot", () => {
    for (const { if: condition = "" } of workflow().jobs) {
      for (const part of [
        /!\s*github\.event\.pull_request\.draft/,
        /pull_request\.head\.repo\.full_name == github\.repository/,
        /pull_request\.user\.login != 'dependabot\[bot\]'/,
      ])
        assert.match(condition, part);
      assert.ok(!condition.includes("||"), "all three must hold");
    }
  });

  it("AC-8: the PR template and open-pr have both review lines", () => {
    const template = section(
      readText(".github/pull_request_template.md"),
      "Commands run",
    );
    const steps = stepsOf(".claude/skills/open-pr/SKILL.md");
    for (const line of [REVIEWER.trim(), SECURITY.trim()]) {
      assert.equal(template.split(`\n- ${line}`).length, 2, line);
      assert.ok(steps.includes(line), `open-pr lacks "${line}"`);
    }
  });

  it("AC-8: open-pr fixes a red check by editing the description", () => {
    const steps = numbered(stepsOf(".claude/skills/open-pr/SKILL.md"));
    assert.ok(
      steps.some(
        (s) =>
          /\bred\b/i.test(s) &&
          /review-verdicts`(?! *:)/.test(s) &&
          /\b(edit|correct|fix|chang|updat)\w*\b[^.]*\b(description|PR body)\b/i.test(
            s,
          ),
      ),
    );
  });

  it("AC-8: open-pr never writes a verdict for a review that didn't happen", () => {
    assert.ok(
      sentences(readText(".claude/skills/open-pr/SKILL.md")).some(
        (s) =>
          /\b(never|don't|do not)\b/i.test(s) &&
          /\b(verdict|pass|review line)\b/i.test(s) &&
          /\breview\b.*\b(didn't|did not|hasn't|has not|wasn't|was not|never) (happen|r[ua]n|been)/i.test(
            s,
          ),
      ),
    );
  });

  it("AC-11: ai-review asks for one verdict: pass, blocked or partial", () => {
    const { review } = aiReview();
    const args = String(review.with.claude_args);
    assert.equal(args.split("--json-schema").length, 2, "one --json-schema");
    const quoted = /--json-schema\s+'([^']*)'/.exec(args);
    assert.ok(quoted, "the schema is single-quoted");
    const schema = JSON.parse(quoted[1]);
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, ["verdict"]);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(Object.keys(schema.properties), ["verdict"]);
    assert.deepEqual(
      schema.properties.verdict.enum.toSorted(),
      words("blocked partial pass"),
    );
    assert.match(review.with.prompt, /structured\s+output/i);
  });

  it("AC-11: the last step gets the output only through env", () => {
    const { steps, review, verdict, text } = aiReview();
    assert.ok(review.id, "the Review step has no id");
    assert.ok(verdict, "no later step has the output in env");
    assert.equal(verdict, steps.at(-1));
    assert.equal(text.match(/outputs\.structured_output/g).length, 1);
    assert.ok(!verdict.run.includes("${{"), verdict.run);
    // Nothing else may skip it or let its failure pass.
    assert.equal(verdict.if, GATE);
    assert.equal(verdict["continue-on-error"], undefined);
  });

  for (const [value, status] of [
    ['{"verdict":"pass"}', 0],
    ['{"verdict":"blocked"}', 1],
    ['{"verdict":"partial"}', 1],
    ['{"verdict":"MARKER"}', 1],
    ["", 1],
    ["MARKER is not JSON", 1],
    ["null", 1],
    ["{}", 1],
  ]) {
    it(`AC-11: the last step, given '${value}', exits ${status}`, () => {
      const { verdict, name } = aiReview();
      assert.ok(verdict?.run, "no step reads the verdict");
      const env = { ...cleanEnv(), [name]: value };
      const argv = ["-e", "-c", verdict.run];
      const r = spawnSync("bash", argv, { env, encoding: "utf8" });
      const output = `${r.stdout}${r.stderr}`;
      assert.equal(r.status, status, output);
      assert.match(output, /^ai-review: [^\n]*\n$/);
      assert.ok(!output.includes("MARKER"), `quotes the value: ${output}`);
    });
  }

  it("AC-12: reviewer's In CI section says which verdict to return", () => {
    const inCi = section(readText(".claude/agents/reviewer.md"), "In CI");
    assert.ok(inCi, "reviewer.md has no In CI section");
    assert.match(inCi, /`blocked` (if|when)[^.;,]*\bany blocking finding/i);
    assert.match(inCi, /`partial` (if|when)[^.;,]*\bincomplete/i);
    assert.match(inCi, /npm run check|step 9\b/);
    assert.match(inCi, /(\bnot\b|n't\b)[^.]*(\bincomplete\b|`partial`)/i);
  });

  for (const [where, read] of [
    [".claude/rules/pr.md", () => readText(".claude/rules/pr.md")],
    ["open-pr step 14", () => openPrStep(14)],
  ]) {
    it(`AC-12: ${where} says a red ai-review stops pr:queue`, () => {
      // Only the lines about ai-review: other checks can be red too.
      const lines = read()
        .split("\n")
        .filter((l) => l.includes("ai-review"));
      assert.ok(
        sentences(lines.join("\n")).some(
          (s) =>
            /\bred\b/i.test(s) &&
            s.includes("npm run pr:queue") &&
            /\b(stops?|refuses?|blocks?|won't|can't|cannot)\b/i.test(s),
        ),
      );
    });
  }

  for (const [how, start] of Object.entries(disguised)) {
    for (const [line, review] of [
      [REVIEWER, REV],
      [SECURITY, SEC],
    ]) {
      const name = line.slice(0, -2);
      it(`AC-14: exits 1 on a second ${name} line ${how}`, () => {
        const second = `${start(name)} blocked MARKER`;
        assertProblems(check(cmds(...PASS, second)), [review]);
      });
    }
  }

  it("AC-14: the command's own output is not a second line", () => {
    const output = "`review-verdicts: security review not needed`";
    const r = check(cmds(...PASS, `- npm run review:verdicts: ${output}`));
    assert.equal(r.status, 0, r.output);
  });
});
