const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  repoRoot,
  readText,
  exists,
  frontmatter,
  h2Headings,
  section,
  table,
} = require("./helpers");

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
