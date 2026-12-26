// Judges the two review lines in a PR description, for `review-verdicts --check`. Pure: no git,
// no env. A problem never quotes the description. Spec: docs/specs/review-verdicts.md.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`.
// A copied `<n>`, `<reason>`, `<name>`, `NAME` or `<finding>` is still a placeholder.
const PASS = /^pass([,.;](?!.*<\w+>)|$)/;
const NOT_NEEDED = /^not needed([,.;]|$)/;
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+(?!NAME:)[^:\s<][^:]*:\s*[^\s<]/;

// A code fence, also after a bullet. Backticks later on the line make it inline code.
const FENCE = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}(?!.*`)|~{3,})/;

// The line without the comments that open and close on it.
function withoutComments(line) {
  let kept = "";
  let at = 0;
  for (;;) {
    const start = line.indexOf("<!--", at);
    const end = start < 0 ? -1 : line.indexOf("-->", start + 4);
    if (end < 0) return kept + line.slice(at);
    kept += line.slice(at, start);
    at = end + 3;
  }
}

// The line as a reader sees it, in lower case: no HTML tags and no `*`, `_` or backtick marks. It
// finds every line for a review, however it is dressed. The verdict is judged on the raw line.
function plain(line) {
  const [first, ...rest] = line.split("<");
  let kept = first;
  for (const part of rest) {
    const end = part.indexOf(">");
    const tag = end >= 0 && /^\/?[a-z]/i.test(part);
    kept += tag ? part.slice(end + 1) : `<${part}`;
  }
  return kept.replace(/[*_`]/g, "").toLowerCase();
}

// The visible lines of the Commands run section: no HTML comments, no code blocks.
function commandsRun(body) {
  const lines = [];
  let inside = false;
  let comment = false;
  let fence = "";
  for (let line of body.split(/\r?\n/)) {
    if (fence) {
      const mark = line.trim();
      // Closed by a line of the same character only, at least as long.
      if (mark.startsWith(fence) && !mark.replaceAll(fence[0], "")) fence = "";
      continue;
    }
    if (comment) {
      const end = line.indexOf("-->");
      if (end < 0) continue;
      line = line.slice(end + 3);
    } else {
      fence = FENCE.exec(line)?.[1] ?? "";
      if (fence) continue;
    }
    line = withoutComments(line);
    // Only a `<!--` that starts a line hides the lines after it.
    comment = /^ {0,3}<!--/.test(line);
    if (comment) continue;
    const heading = /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === "Commands run";
    else if (inside) lines.push(line);
  }
  return lines;
}

// What is wrong with the review lines; empty when they pass. `changed` is every changed file,
// `sensitive` those that need a security review, safe to print.
export function verdictProblems(body, changed, sensitive) {
  const lines = commandsRun(body);
  const docsOnly = changed.every((path) => /^docs\/.*\.md$/s.test(path));

  // The problem with the one line for `name`, if any. `judge` gets the text after the name.
  const problem = (name, judge) => {
    const wanted = name.toLowerCase();
    const found = lines.filter((line) => plain(line).includes(wanted));
    if (found.length === 0) return `Commands run has no "${name}" line`;
    if (found.length > 1)
      return `Commands run has more than one "${name}" line`;
    const start = `- ${name}`;
    if (!found[0].startsWith(start))
      return `the "${name}" line must start with "${start}"`;
    return judge(found[0].slice(start.length).trim());
  };

  return [
    problem("Reviewer (in session):", (verdict) =>
      PASS.test(verdict) || (docsOnly && NOT_RUN.test(verdict))
        ? undefined
        : '"Reviewer (in session):" must say "pass", or "not run: <reason>" when every changed file is Markdown under docs/',
    ),
    problem("Security review:", (verdict) => {
      if (PASS.test(verdict) || ACCEPTED.test(verdict)) return undefined;
      if (!NOT_NEEDED.test(verdict))
        return '"Security review:" must say "pass", "accepted by <name>: <finding>" or "not needed"';
      if (sensitive.length === 0) return undefined;
      return `"Security review:" says "not needed", but these need one: ${sensitive.join(", ")}`;
    }),
  ].filter(Boolean);
}
