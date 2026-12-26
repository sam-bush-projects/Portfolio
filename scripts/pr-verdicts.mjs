// Judges the verdict lines in a PR description, for `review-verdicts --check`
// (docs/specs/review-verdicts.md). Pure: no git, no env. A problem never quotes the description,
// which anyone who can edit the PR controls.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`.
const PASS = /^pass(?:$|[,.;])/;
const NOT_NEEDED = /^not needed(?:$|[,.;])/;
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+[^:\s<][^:]*:\s*[^\s<]/;
// What the template and open-pr leave to fill in; no verdict passes with one left. Elsewhere in a
// verdict, NAME and FINDING are ordinary words.
const PLACEHOLDER =
  /<(?:n|reason|name|finding)>|\bround\s+<|\baccepted by\s+NAME\b|:\s*FINDING\b/;

// What can sit between the words of a name: `**Security review**:`, `~~Security review~~:`,
// `<b>Security review</b>:`.
const GAP = "(?:[\\s*_`~]|<[^<>]*>)*";

const QUOTE = /^ {0,3}>/;
const LIST_ITEM = /^ *(?:(?:[-*+]|\d+[.)]) +)+/;
// The start of a code block. Later backticks make it inline code.
const FENCE = /^ {0,3}(?<fence>`{3,}(?!.*`)|~{3,})/;
const INLINE_CODE_OR_COMMENT =
  /(?<!`)(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`)|<!--/g;

// The line with each tab as the spaces up to the next tab stop.
const expandTabs = (line) =>
  line
    .split("\t")
    .map((text, i, all) =>
      i < all.length - 1 ? text.padEnd(4 * (text.length >> 2) + 4) : text,
    )
    .join("");

// The line without the comments that end on it; comment marks in inline code are text.
function withoutComments(line) {
  let shown = "";
  let from = 0;
  for (const { 0: mark, index } of line.matchAll(INLINE_CODE_OR_COMMENT)) {
    if (mark !== "<!--" || index < from) continue;
    // From the first `-`: `<!-->` is a whole comment.
    const end = line.indexOf("-->", index + 2);
    if (end < 0) break;
    shown += line.slice(from, index);
    from = end + 3;
  }
  return shown + line.slice(from);
}

// The line without the quote marks it starts with, at most `max`, and how many there were.
function unquote(line, max = Infinity) {
  let quotes = 0;
  let text = line;
  for (; quotes < max && QUOTE.test(text); quotes++)
    text = text.replace(QUOTE, "");
  return { text, quotes };
}

// A blank line is in whatever is open, so its indent has no limit.
const indentOf = (text) => (text.trim() === "" ? Infinity : text.search(/\S/));

// The lines of the Commands run section that GitHub shows as text: no comments, no code blocks.
function commandsRun(body) {
  const lines = [];
  let inside = false;
  let comment = false;
  // The open code block: its fence, the quotes around it and the indent of its list item's text.
  let block;
  // The list items around the line: the quotes each is in and the indent of its text.
  let items = [];
  for (const raw of body.split(/\r?\n/)) {
    let line = expandTabs(raw);
    let indent = 0; // Where the text of the list item around the line starts.
    if (comment) {
      // The rest of the line that ends a comment is not Markdown, so it opens no code block.
      const end = line.indexOf("-->");
      if (end < 0) continue;
      line = line.slice(end + 3);
    } else {
      // In a code block, a `>` beyond its own quotes is code.
      const { text, quotes } = unquote(line, block?.quotes);
      // A block also ends where its quote or list item does.
      if (block && quotes === block.quotes && indentOf(text) >= block.indent) {
        const mark = text.trim();
        // Indented by 4 spaces or more, a fence is code.
        const closes =
          indentOf(text) < block.indent + 4 &&
          mark.startsWith(block.fence) &&
          !mark.replaceAll(block.fence.charAt(0), "");
        if (closes) block = undefined;
        continue;
      }
      block = undefined;
      const rest = unquote(line);
      items = items.filter(
        (item) =>
          item.quotes < rest.quotes ||
          (item.quotes === rest.quotes && item.indent <= indentOf(rest.text)),
      );
      const marker = LIST_ITEM.exec(rest.text)?.[0];
      if (marker) items.push({ quotes: rest.quotes, indent: marker.length });
      const last = items.at(-1);
      indent = last?.quotes === rest.quotes ? last.indent : 0;
      const fence = FENCE.exec(rest.text.slice(indent))?.groups?.fence;
      if (fence) {
        block = { fence, quotes: rest.quotes, indent };
        continue;
      }
    }
    line = withoutComments(line);
    // Only a comment that starts a line, after any quote or list mark, hides the lines after it.
    comment = /^ {0,3}<!--/.test(unquote(line).text.slice(indent));
    if (comment) continue;
    const heading = /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === "Commands run";
    else if (inside) lines.push(line);
  }
  return lines;
}

// What is wrong with the description's verdicts; empty when they pass.
export function verdictProblems(body, changed, sensitive) {
  const lines = commandsRun(body);
  const problems = [];
  // The verdict on the one `- ` line that starts with `name`, or "" if it still has a placeholder.
  // A problem if there is none, or if more than one line has the name anywhere, in any Markdown or
  // case: the lines may contradict.
  const verdict = (name) => {
    const start = `- ${name}`;
    const tokens = name.match(/\w+|[^\w\s]/g) ?? [];
    const named = new RegExp(
      tokens.map((token) => token.replace(/\W/, "\\$&")).join(GAP),
      "i",
    );
    const found = lines.filter((line) => named.test(line));
    if (found.length === 1 && found[0]?.startsWith(start)) {
      const said = found[0].slice(start.length).trim();
      return PLACEHOLDER.test(said) ? "" : said;
    }
    const count =
      found.length > 1
        ? `more than one "${name}" line`
        : `no line starting "${start}"`;
    problems.push(`Commands run has ${count}`);
    return undefined;
  };

  const reviewer = verdict("Reviewer (in session):");
  const docsOnly = changed.every(
    (path) => path.startsWith("docs/") && path.endsWith(".md"),
  );
  if (
    reviewer !== undefined &&
    !PASS.test(reviewer) &&
    !(docsOnly && NOT_RUN.test(reviewer))
  ) {
    problems.push(
      '"Reviewer (in session):" must say "pass", or "not run: <reason>" when every changed file is Markdown under docs/, with no placeholder left',
    );
  }

  const security = verdict("Security review:");
  if (security === undefined || PASS.test(security) || ACCEPTED.test(security))
    return problems;
  if (!NOT_NEEDED.test(security)) {
    problems.push(
      '"Security review:" must say "pass", "accepted by <name>: <finding>" or "not needed", with no placeholder left',
    );
  } else if (sensitive.length > 0) {
    problems.push(
      `"Security review:" says "not needed", but these need a security review: ${sensitive.join(", ")}`,
    );
  }
  return problems;
}
