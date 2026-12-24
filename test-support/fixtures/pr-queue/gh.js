// Fake `gh` for harness/pr-queue.test.js. See README.md.
const { appendFileSync, readFileSync } = require("node:fs");

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
const { PR_QUEUE_FIXTURE: fixture, PR_QUEUE_LOG: log } = process.env;
if (!fixture || !log)
  fail("fake gh: PR_QUEUE_FIXTURE and PR_QUEUE_LOG must be set");
appendFileSync(log, `${JSON.stringify(args)}\n`);
if (args[0] !== "api")
  fail(`fake gh: unsupported command: gh ${args.join(" ")}`);
if (args.includes("--paginate")) fail("fake gh: --paginate is not allowed");

// Flags of `gh api` that take a value, so their value is not the path.
const WITH_VALUE = new Set(
  "-H --header -X --method -f --raw-field -F --field -q --jq -t --template --hostname --input --cache -p --preview".split(
    " ",
  ),
);
const targetOf = (argv) =>
  argv.find(
    (arg, i) => i > 0 && !arg.startsWith("-") && !WITH_VALUE.has(argv[i - 1]),
  );
const pathAndQuery = (target = "") => target.replace(/^\//, "").split("?");
const target = targetOf(args);
if (!target) fail("fake gh: gh api needs a path");
const [path, query = ""] = pathAndQuery(target);
const pageField = args.find((arg) => arg.startsWith("page="));
const page = Number(new URLSearchParams(pageField ?? query).get("page") ?? 1);

let body = JSON.parse(readFileSync(fixture, "utf8"))[path]?.[page - 1];
if (body?.$calls) {
  // The nth call to exactly this path gets the nth answer; the log holds this one.
  const nth = readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .filter((line) => pathAndQuery(targetOf(JSON.parse(line)))[0] === path);
  body = body.$calls[Math.min(nth.length, body.$calls.length) - 1];
}
if (body === undefined) fail("gh: Not Found (HTTP 404)");
if (body.$fail) {
  const { stderr, stdout = "", status = 1 } = body.$fail;
  process.stdout.write(stdout);
  process.stderr.write(`${stderr}\n`);
  process.exit(status);
}
process.stdout.write(JSON.stringify(body));
