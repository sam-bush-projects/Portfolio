// Stub `gh api` for the last step of job `fix`, over the state in STUB_STATE,
// which also logs each request.
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.STUB_STATE, "utf8"));
const fields = {};
let url = "",
  method,
  input,
  jq,
  paginate,
  slurp;
for (let i = 1; i < args.length; i++) {
  const [flag, inline] = args[i].startsWith("--")
    ? args[i].split(/=(.*)/s)
    : [args[i]];
  const next = () => inline ?? args[++i];
  if (flag === "-X" || flag === "--method") method = next();
  else if (["-f", "-F", "--field", "--raw-field"].includes(flag)) {
    const [key, raw] = next().split(/=(.*)/s);
    const typed = (flag === "-F" || flag === "--field") && raw.startsWith("@");
    const value = typed
      ? fs.readFileSync(raw === "@-" ? 0 : raw.slice(1), "utf8")
      : raw;
    if (key.endsWith("[]")) (fields[key.slice(0, -2)] ??= []).push(value);
    else fields[key] = value;
  } else if (flag === "--input") input = next();
  else if (flag === "-q" || flag === "--jq") jq = next();
  else if (flag === "-H" || flag === "--header") next();
  else if (flag === "--paginate") paginate = true;
  else if (flag === "--slurp") slurp = true;
  else if (/^[/]?repos[/]/.test(flag)) url = args[i].replace(/^[/]/, "");
}
const body = input
  ? JSON.parse(fs.readFileSync(input === "-" ? 0 : input, "utf8"))
  : fields;
method ??= input || Object.keys(fields).length ? "POST" : "GET";
state.calls.push({ args, method, url, body });
const save = () =>
  fs.writeFileSync(process.env.STUB_STATE, JSON.stringify(state));
save();
const fail = () => {
  process.stderr.write("gh: request failed (HTTP 404) " + method + " " + url);
  process.exit(1);
};
const print = (data) => {
  const text = JSON.stringify(data);
  process.stdout.write(
    jq ? execFileSync("jq", ["-rc", jq], { input: text }) : text,
  );
};
const [route, query] = url.split("?");
const path = decodeURIComponent(route).replace("repos/acme/site/", "");
const id = Number((/^issues[/]comments[/]([0-9]+)$/.exec(path) || [])[1]);
if (method === "GET" && path === "compare/" + state.master + "...claude/pr-1") {
  if (state.compare === "fail") fail();
  print({
    merge_base_commit: { sha: state.contains ? state.master : "0".repeat(40) },
  });
} else if (method === "GET" && path === "issues/1/comments") {
  const params = new URLSearchParams(query);
  const size = Number(params.get("per_page") || fields.per_page || 30);
  const pages = [];
  for (let i = 0; i < state.comments.length; i += size)
    pages.push(state.comments.slice(i, i + size));
  if (!paginate) print(pages[Number(params.get("page") || 1) - 1] || []);
  else if (slurp) print(pages);
  else if (jq) pages.forEach(print);
  else print(state.comments);
} else if (method === "POST" && path === "issues/1/comments") {
  const comment = {
    id: 500 + state.comments.length,
    body: body.body,
    user: { login: "github-actions[bot]" },
  };
  state.comments.push(comment);
  save();
  print(comment);
} else if (method === "PATCH" && state.comments.some((c) => c.id === id)) {
  state.comments.find((c) => c.id === id).body = body.body;
  save();
  print({ id });
} else if (method === "POST" && path === "issues/1/labels") {
  state.labels.push(...[body.labels ?? body].flat());
  save();
  print([]);
} else fail();
