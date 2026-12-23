// `npm run slice:size [-- --base <ref>]`: core lines and specs touched, from the
// merge base with <ref> to the working tree. Exit 0 within the cap, 1 over it or
// with two specs, 2 when it can't measure.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { coreLines, isCoreFile } from "./core-lines.mjs";
import helpers from "../harness/helpers.js";

/** @returns {never} */
function fail(reason) {
  process.stderr.write(`slice-size: ${reason.replace(/\s*\n\s*/g, " ")}\n`);
  process.exit(2);
}

function git(...args) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const { error, status, stdout, stderr } = spawnSync("git", args, options);
  if (error) fail(`git failed: ${error.message}`);
  if (status !== 0)
    fail(`git failed: ${stderr.trim().split("\n")[0] || `exit ${status}`}`);
  return stdout;
}

function read(path) {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

const args = process.argv.slice(2);
let base = "origin/master";
if (args.length === 2 && args[0] === "--base") base = args[1];
else if (args.length > 0) fail("usage: slice-size [--base <ref>]");
if (base.startsWith("-")) fail(`bad base ref ${base}`);

const root = git("rev-parse", "--show-toplevel").replace(/\n$/, "");
const agentsMd =
  read(join(root, "AGENTS.md"))?.toString() ?? fail("cannot read AGENTS.md");
const [target, cap] = [
  "Core lines per slice",
  "Core lines per slice, hard cap",
].map((name) => {
  const value = helpers.readLimit(agentsMd, name);
  if (Number.isNaN(value)) fail(`AGENTS.md: Limits has no "${name}" row`);
  return value;
});

const from = git("merge-base", base, "HEAD").trim();
// The flags override user settings that would change the counts.
const flags =
  "-w -M -l0 --numstat -z --no-ext-diff --no-textconv --no-relative";
const fields = git(
  ...["-C", root, "diff", ...flags.split(" ")],
  ...["--diff-algorithm=myers", from, "--"],
).split("\0");
const records = [];
for (let i = 0; i < fields.length - 1; i++) {
  const [added, deleted, ...rest] = fields[i].split("\t");
  let path = rest.join("\t");
  // A rename leaves the path empty; the old and new paths follow.
  if (path === "") path = fields[(i += 2)];
  records.push({ added, deleted, path });
}

const others = ["ls-files", "--others", "--exclude-standard", "-z"];
for (const path of git("-C", root, ...others).split("\0")) {
  if (path === "") continue;
  const data = isCoreFile(path) ? read(join(root, path)) : null;
  const text = data && !data.includes(0) ? data.toString() : "";
  const added = text.split("\n").length - (text === "" || text.endsWith("\n"));
  records.push({ added, deleted: 0, path });
}

const total = coreLines(records);
const specs = records
  .map((r) => /^docs\/specs\/([^/]+)\.md$/.exec(r.path)?.[1])
  .filter((name) => name && name !== "README" && name !== "_template")
  .sort();
const over = [
  total > cap && " — over cap",
  specs.length > 1 && " — more than one spec",
].filter(Boolean);
const note =
  over.join("") ||
  (total > target ? " — over target: say why it is one slice under Risks" : "");
process.stdout.write(
  `slice-size: ${total} core lines (target ${target}, cap ${cap}), specs touched: ${specs.join(", ") || "none"}${note}\n`,
);
process.exitCode = over.length > 0 ? 1 : 0;
