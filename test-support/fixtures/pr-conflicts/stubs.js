// Stubs for `gh`, `git`, `node` and `sleep` in the steps of pr-conflicts.yml:
// `stubs.js <tool> <args>...`. Each call goes, in order, to the STUB_LOG file.
// PRs #1, #2 and #3 are open. The first STUB_FAILS fetches that ask for #2's
// ref fail. Comments live in the STUB_STATE file, by PR number.
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const [tool, ...args] = process.argv.slice(2);
const { STUB_LOG, STUB_STATE, STUB_FAILS } = process.env;

const calls = () =>
  fs
    .readFileSync(STUB_LOG, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const asksFor2 = ([name, command, ...rest]) =>
  name === "git" &&
  command === "fetch" &&
  rest.some((arg) => arg.includes("refs/pull/2/head"));

fs.appendFileSync(STUB_LOG, `${JSON.stringify([tool, ...args])}\n`);

function git() {
  const call = [tool, ...args];
  if (!asksFor2(call)) return;
  if (calls().filter(asksFor2).length > Number(STUB_FAILS)) return;
  process.stderr.write("fatal: couldn't find remote ref refs/pull/2/head\n");
  process.exit(128);
}

// pr-conflicts.mjs: every ref it is given conflicts.
function node() {
  const comments = {};
  for (const arg of args) {
    const [, n] = /^origin\/pr\/(\d+)$/.exec(arg) ?? [];
    if (n) comments[n] = `<!-- pr-conflicts -->\n\nconflicts of #${n}`;
  }
  process.stdout.write(JSON.stringify({ mainConflicts: [], comments }));
}

function gh() {
  const after = (flag) =>
    args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
  const url = args.find((arg) => arg.startsWith("repos/"));
  if (url.includes("/pulls?")) return process.stdout.write("1\n2\n3\n");
  const state = JSON.parse(fs.readFileSync(STUB_STATE, "utf8"));
  const method = after("-X") ?? "GET";
  const body = after("-f")?.replace(/^body=/, "");
  const [, n] = /\/issues\/(\d+)\/comments/.exec(url) ?? [];
  if (method === "GET") {
    const input = JSON.stringify(state[n] ?? []);
    return process.stdout.write(
      execFileSync("jq", ["-r", after("--jq")], { input }),
    );
  }
  if (method === "POST") {
    const user = { login: "github-actions[bot]" };
    (state[n] ??= []).push({ id: 500 + Number(n), body, user });
  } else {
    const id = Number(url.split("/").pop());
    Object.values(state)
      .flat()
      .find((comment) => comment.id === id).body = body;
  }
  fs.writeFileSync(STUB_STATE, JSON.stringify(state));
}

({ git, gh, node, sleep: () => {} })[tool]();
