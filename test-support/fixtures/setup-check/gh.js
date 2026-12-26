// Fake `gh` for harness/setup-check.test.js. See README.md.
const { appendFileSync, readFileSync } = require("node:fs");

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
const { SETUP_CHECK_FIXTURE: fixture, SETUP_CHECK_LOG: log } = process.env;
if (!fixture || !log)
  fail("fake gh: SETUP_CHECK_FIXTURE and SETUP_CHECK_LOG must be set");
appendFileSync(log, `${JSON.stringify(args)}\n`);
if (args[0] !== "api")
  fail(`fake gh: unsupported command: gh ${args.join(" ")}`);
const banned = /^(--paginate|--slurp|--jq|-q|--template|-t|--include|-i)\b/;
const flag = args.find((arg) => banned.test(arg));
if (flag) fail(`fake gh: ${flag} is not allowed`);

// Flags of `gh api` that take a value, so their value is not the path.
const WITH_VALUE = new Set(
  "-H --header -X --method -f --raw-field -F --field --hostname --input --cache -p --preview".split(
    " ",
  ),
);
const target = args.find(
  (arg, i) => i > 0 && !arg.startsWith("-") && !WITH_VALUE.has(args[i - 1]),
);
if (!target) fail("fake gh: gh api needs a path");
const [path, query = ""] = target.replace(/^\//, "").split("?");
const params = new URLSearchParams(query);
for (const arg of args)
  if (/^(page|per_page)=/.test(arg)) params.set(...arg.split("="));

// As gh does: -X or --method, else POST when a field or a body is given, else GET.
let method;
let hasBody = false;
args.forEach((arg, i) => {
  const given = /^(?:-X|--method(?==|$))=?(.*)$/.exec(arg);
  if (given) method = (given[1] || args[i + 1])?.toUpperCase();
  if (/^(-f|-F|--field|--raw-field|--input)/.test(arg)) hasBody = true;
});
method ??= hasBody ? "POST" : "GET";
// A write has its own key, so it never gets the answer to a read.
const key = method === "GET" ? path : `${method} ${path}`;

const body = JSON.parse(readFileSync(fixture, "utf8"))[key];
if (body === undefined) fail("gh: Not Found (HTTP 404)");
if (body.http) fail(`gh: request failed (HTTP ${body.http})`);
// A list is served like GitHub does: 30 a page unless asked, 100 at most.
const size = Math.min(Number(params.get("per_page") ?? 30), 100);
const start = (Number(params.get("page") ?? 1) - 1) * size;
const page = (list) => list.slice(start, start + size);
let answer = Array.isArray(body) ? page(body) : body;
// GitHub also pages a list inside an object, next to the total.
if ("total_count" in body)
  answer = Object.fromEntries(
    Object.entries(body).flatMap(([key, value]) =>
      Array.isArray(value)
        ? [
            [key, page(value)],
            ["total_count", value.length],
          ]
        : [[key, value]],
    ),
  );
process.stdout.write(JSON.stringify(answer));
