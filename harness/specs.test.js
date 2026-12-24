const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const prettier = require("prettier");
const {
  repoRoot,
  readText,
  exists,
  frontmatter,
  h2Headings,
  section,
  table,
} = require("./helpers");
const { cleanEnv } = require("../test-support/clean-env.cjs");

const SPECS_DIR = "docs/specs";
const STATUSES = ["draft", "approved", "implemented", "superseded"];
const TEMPLATE_SECTIONS = [
  "Problem",
  "Scope",
  "Behaviour",
  "Acceptance criteria",
  "Open questions",
  "Decisions",
  "Dependencies",
  "Results",
];

const specFiles = fs
  .readdirSync(path.join(repoRoot, SPECS_DIR))
  .filter((name) => name.endsWith(".md"))
  .filter((name) => name !== "README.md" && name !== "_template.md")
  .sort();

/**
 * Criteria of a spec: [{ id: 3, text, dropped }] from `- **AC-3:** …` bullets.
 * A dropped criterion is struck through (`- ~~**AC-3:** …~~`) and keeps its number.
 */
function criteria(markdown) {
  const body = section(markdown, "Acceptance criteria") ?? "";
  const starts = [...body.matchAll(/^- (~~)?\*\*AC-(\d+):\*\*/gm)];
  return starts.map((match, i) => ({
    id: Number(match[2]),
    dropped: Boolean(match[1]),
    text: body.slice(match.index, starts[i + 1]?.index ?? body.length),
  }));
}

/** Proof file paths named by a criterion: `Proof: \`a.test.js\``. */
function proofPaths(text) {
  return [...text.matchAll(/Proof:\s*`([^`]+)`/g)].map((m) => m[1]);
}

function checkCriteriaShape(file, markdown) {
  const acs = criteria(markdown);
  assert.ok(acs.length > 0, `${file}: no AC-n criteria found`);
  assert.deepEqual(
    acs.map((ac) => ac.id),
    acs.map((_, i) => i + 1),
    `${file}: criteria must be AC-1..AC-${acs.length} in order, no duplicates`,
  );
  for (const ac of acs.filter((criterion) => !criterion.dropped)) {
    assert.ok(
      proofPaths(ac.text).length > 0 || /Live procedure/.test(ac.text),
      `${file}: AC-${ac.id} has neither "Proof: \`<file>\`" nor "Live procedure"`,
    );
  }
}

/** Index rows from the README: { file, status } using the Spec link target. */
function indexRows() {
  const readme = readText(`${SPECS_DIR}/README.md`);
  const body = section(readme, "Index");
  assert.ok(body, "docs/specs/README.md has no `## Index` section");
  return table(body).map((row) => {
    const link = /\]\(([^)]+)\)/.exec(row.Spec ?? "");
    return { file: link?.[1] ?? "", status: row.Status ?? "" };
  });
}

/** "approved (AC-11 pending after merge)" counts as approved. */
function baseStatus(cell) {
  return cell.trim().split(/\s/)[0];
}

/**
 * Criteria an index status marks pending: "approved (AC-6 to AC-10 pending,
 * slice 2)" or "(AC-6, AC-7 pending; AC-8 after merge)". Their proof files
 * may not exist yet (a later slice or a live procedure).
 */
function pendingCriteria(cell) {
  const ids = new Set();
  for (const clause of (/\(([^)]*)\)/.exec(cell)?.[1] ?? "").split(";")) {
    if (!/pending/.test(clause)) continue;
    for (const m of clause.matchAll(/AC-(\d+)(?:\s+to\s+AC-(\d+))?/g)) {
      const from = Number(m[1]);
      for (let id = from; id <= Number(m[2] ?? from); id += 1) ids.add(id);
    }
  }
  return ids;
}

describe("specs-first", () => {
  it("AC-1: every spec has valid status, phase and packages frontmatter", () => {
    assert.ok(specFiles.length > 0, "no specs found");
    for (const name of specFiles) {
      const fm = frontmatter(readText(`${SPECS_DIR}/${name}`));
      assert.ok(
        STATUSES.includes(fm.status),
        `${name}: status "${fm.status}" is not one of ${STATUSES.join(", ")}`,
      );
      assert.ok(
        typeof fm.phase === "string" && fm.phase.length > 0,
        `${name}: missing phase`,
      );
      assert.ok(
        Array.isArray(fm.packages) && fm.packages.length > 0,
        `${name}: packages must be a non-empty list`,
      );
    }
  });

  it("AC-2: the README index lists every spec once, with its status", () => {
    const rows = indexRows();
    for (const row of rows) {
      assert.ok(
        exists(`${SPECS_DIR}/${row.file}`),
        `index row points to missing file "${row.file}"`,
      );
    }
    for (const name of specFiles) {
      const matching = rows.filter((row) => row.file === name);
      assert.equal(matching.length, 1, `${name}: expected exactly 1 index row`);
      const fm = frontmatter(readText(`${SPECS_DIR}/${name}`));
      assert.equal(
        baseStatus(matching[0].status),
        fm.status,
        `${name}: index status "${matching[0].status}" disagrees with frontmatter "${fm.status}"`,
      );
    }
  });

  it("AC-3: criteria are numbered AC-1..n and each names a proof or live procedure", () => {
    for (const name of specFiles) {
      checkCriteriaShape(name, readText(`${SPECS_DIR}/${name}`));
    }
  });

  it("AC-4: approved and implemented specs name proof files that contain AC-n:", () => {
    for (const name of specFiles) {
      const markdown = readText(`${SPECS_DIR}/${name}`);
      const { status } = frontmatter(markdown);
      if (status !== "approved" && status !== "implemented") continue;
      const slug = name.replace(/\.md$/, "");
      const row = indexRows().find((r) => r.file === name);
      const pending = pendingCriteria(row?.status ?? "");
      for (const ac of criteria(markdown)) {
        if (pending.has(ac.id)) continue;
        for (const proof of proofPaths(ac.text)) {
          assert.ok(
            exists(proof),
            `${name}: AC-${ac.id} proof ${proof} is missing`,
          );
          const source = readText(proof);
          assert.ok(
            source.includes(`AC-${ac.id}:`),
            `${name}: ${proof} has no test named "AC-${ac.id}:"`,
          );
          assert.ok(
            source.includes(`"${slug}"`),
            `${name}: ${proof} has no describe("${slug}")`,
          );
        }
      }
    }
  });

  it("AC-4: criteria an index row marks pending are skipped until built", () => {
    assert.deepEqual(
      [...pendingCriteria("approved (AC-6 to AC-10 pending, slice 2)")],
      [6, 7, 8, 9, 10],
    );
    assert.deepEqual(
      [...pendingCriteria("approved (AC-6, AC-7 pending; AC-8 after merge)")],
      [6, 7],
    );
    assert.equal(pendingCriteria("implemented").size, 0);
  });

  it("AC-5: the template has the frontmatter keys, sections and well-formed criteria", () => {
    const template = readText(`${SPECS_DIR}/_template.md`);
    const fm = frontmatter(template);
    for (const key of ["status", "phase", "packages"]) {
      assert.ok(key in fm, `_template.md: frontmatter is missing "${key}"`);
    }
    const headings = h2Headings(template);
    for (const name of TEMPLATE_SECTIONS) {
      assert.ok(headings.includes(name), `_template.md: missing ## ${name}`);
    }
    checkCriteriaShape("_template.md", template);
  });

  it("AC-6: fast-feedback is implemented with AC-11 recorded", () => {
    const markdown = readText(`${SPECS_DIR}/fast-feedback.md`);
    assert.equal(frontmatter(markdown).status, "implemented");
    const results = table(section(markdown, "Results") ?? "");
    const ac11 = results.find((row) => row.AC === "AC-11");
    assert.ok(ac11, "fast-feedback Results table has no AC-11 row");
    assert.match(ac11.Result, /✅/, "AC-11 result is not recorded as passing");
  });
});

const INDEX = `${SPECS_DIR}/README.md`;
const IGNORE = "<!-- prettier-ignore -->\n";

// Loaded per test, so the tests above still run while the checker is missing.
const checkSpecIndex = (text) => require("./spec-index").checkSpecIndex(text);

const slugOf = (row) => /\]\(([^)]+)\.md\)/.exec(row)[1];

/** An index row in the required form: single spaces, no padding. */
const unpadded = (row) =>
  `| ${row
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim())
    .join(" | ")} |`;

/** The real README with its index rewritten in the required form. */
function goodIndex() {
  const [intro, index] = readText(INDEX).split("\n## Index\n");
  const [header, , ...rows] = index.split("\n").filter((l) => /^\|/.test(l));
  rows.sort((a, b) => (slugOf(a) < slugOf(b) ? -1 : 1));
  const lines = [header, "|---|---|---|---|", ...rows].map(unpadded);
  return {
    text: `${intro}\n## Index\n\n${IGNORE}${lines.join("\n")}\n`,
    header: lines[0],
    rows: lines.slice(2),
  };
}

describe("conflict-autofix", () => {
  it("AC-11: the real spec index passes the check", () => {
    assert.deepEqual(checkSpecIndex(readText(INDEX)), []);
  });

  it("AC-11: swapped rows, padding and a missing prettier-ignore each fail", () => {
    const { text, header, rows } = goodIndex();
    assert.deepEqual(checkSpecIndex(text), [], "the known good index");
    const [a, b] = rows;
    const pad = (line) => line.replace(" |", "    |");
    const cases = {
      "swapped rows": [`${a}\n${b}`, `${b}\n${a}`, [slugOf(a), slugOf(b)]],
      "padded row": [b, pad(b), [slugOf(b)]],
      "padded header": [header, pad(header)],
      "no prettier-ignore": [IGNORE, ""],
    };
    for (const [name, [from, to, slugs]] of Object.entries(cases)) {
      const bad = text.replace(from, () => to);
      assert.notEqual(bad, text, `${name}: the edit changed nothing`);
      const messages = checkSpecIndex(bad);
      assert.ok(messages.length > 0, `${name}: no message`);
      if (!slugs) continue;
      assert.ok(
        slugs.some((slug) => messages.join("\n").includes(slug)),
        `${name}: no message names ${slugs}: ${messages}`,
      );
    }
  });

  it("AC-12: rows added apart in slug order merge without a conflict", async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-index-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const options = { cwd: dir, env: cleanEnv(), encoding: "utf8" };
    const git = (...args) => execFileSync("git", args, options);
    const file = path.join(dir, "README.md");
    const config = await prettier.resolveConfig(path.join(repoRoot, INDEX));
    const commit = (text) => {
      fs.writeFileSync(file, text);
      git("add", "README.md");
      git("commit", "-q", "--no-verify", "-m", "index");
    };
    git("init", "-q", "-b", "master");
    git("config", "user.name", "T");
    git("config", "user.email", "t@example.invalid");
    git("config", "commit.gpgsign", "false");
    const base = readText(INDEX);
    commit(base);

    // Inserts one row before the first later slug, without re-sorting.
    async function branch(slug) {
      git("checkout", "-q", "-b", slug, "master");
      const lines = base.split("\n");
      const isRow = (line) => /^\|.*\.md\)/.test(line);
      let at = lines.findIndex((l) => isRow(l) && slugOf(l) > slug);
      if (at === -1) at = lines.findLastIndex(isRow) + 1;
      const row = `| [${slug}](${slug}.md) | harness | root | draft |`;
      lines.splice(at, 0, row);
      const options = { ...config, parser: "markdown" };
      commit(await prettier.format(lines.join("\n"), options));
    }
    const merge = (a, b) =>
      spawnSync("git", ["merge-tree", "--write-tree", a, b], options);

    const long = "aaa-a-new-spec-with-a-name-longer-than-every-listed-one";
    assert.ok(specFiles.every((name) => name.length < long.length));
    for (const slug of [long, "zz-new", "zz-other"]) await branch(slug);

    const apart = merge(long, "zz-new");
    assert.equal(apart.status, 0, `rows far apart: ${apart.stdout}`);
    const sameGap = merge("zz-new", "zz-other");
    assert.equal(sameGap.status, 1, "control: rows in one gap must conflict");

    const merged = git("show", `${apart.stdout.split("\n")[0]}:README.md`);
    assert.ok(
      merged.includes(`(${long}.md)`) && merged.includes("(zz-new.md)"),
    );
    assert.deepEqual(checkSpecIndex(merged), []);
  });

  it('AC-12: the README workflow and write-spec say "in slug order"', () => {
    assert.match(section(readText(INDEX), "Workflow"), /in slug order/);
    const skill = readText(".claude/skills/write-spec/SKILL.md");
    const step = section(skill, "Steps")
      .split("\n")
      .find((line) => /add .*row.*index/i.test(line));
    assert.ok(step, "write-spec has no step that adds the index row");
    assert.match(step, /in slug order/);
  });
});
