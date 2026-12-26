// Judges the verdict lines in a PR description, for `review-verdicts --check`
// (docs/specs/review-verdicts.md). Pure: no git, no env. A problem never quotes the description,
// which anyone who can edit the PR controls.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`.
const PASS = /^pass(?:$|[,.;])/;
const NOT_NEEDED = /^not needed(?:$|[,.;])/;
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+[^:\s<][^:]*:\s*[^\s<]/;
// Quotes, spaces and Markdown around a word: `NAME`, "NAME", **NAME**.
const AROUND = "[^\\p{L}\\p{N}:<]*";
const WORD_END = "(?!_*[\\p{L}\\p{N}])";
// What the template and open-pr leave to fill in; no verdict passes with one left. Elsewhere in a
// verdict, NAME and FINDING are ordinary words. A finding or reason may start with a quoted tag,
// but not be only that.
const PLACEHOLDER = new RegExp(
  [
    "<(?:n|reason|name|finding)>",
    "\\bround\\s+<",
    `\\baccepted by${AROUND}(?:<|NAME${WORD_END})`,
    `:${AROUND}FINDING${WORD_END}`,
    `^(?:not run|accepted by[^:]*):${AROUND}<[^<>]*>${AROUND}$`,
  ].join("|"),
  "u",
);

// What can sit between the letters and signs of a name, written in any case: `**Security review**:`,
// `Secur**ity** review :`, `<b>Security review</b>:`.
const GAP = "(?:[\\s*_`~\\\\]|</?[a-z][^<>]*>)*";

const QUOTE = /^ {0,3}> ?/;
const LIST_ITEM =
  /^(?<mark> {0,3}(?:[-*+]|(?<number>\d{1,9})[.)]))(?<gap> *)(?<rest>.*)$/;
// The start of a code block. Later backticks make it inline code.
const FENCE = /^ {0,3}(?<fence>`{3,}(?!.*`)|~{3,})/;
const COMMENT = /^ {0,3}<!--/;
// `---`, `* * *`: a line across the page, not list items.
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const HEADING = /^ {0,3}#{1,6}(?: |$)/;
// Right under a paragraph, this makes it a heading.
const UNDERLINE = /^ {0,3}(?:=+|-+) *$/;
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

// The text without its comments, and whether the last one is still open. In Markdown, comment marks
// in inline code are text, and a comment that does not end on its line is too. In HTML neither is.
function withoutComments(text, html) {
  let shown = "";
  let from = 0;
  for (const { 0: mark, index } of text.matchAll(
    html ? /<!--/g : INLINE_CODE_OR_COMMENT,
  )) {
    if (mark !== "<!--" || index < from) continue;
    // From the first `-`: `<!-->` is a whole comment.
    const end = text.indexOf("-->", index + 2);
    if (end < 0 && html)
      return { shown: shown + text.slice(from, index), open: true };
    if (end < 0) break;
    shown += text.slice(from, index);
    from = end + 3;
  }
  return { shown: shown + text.slice(from), open: false };
}

// `containers`, below, is what a line's text sits in, outermost first: `QUOTED` for a quote, or for
// a list item how far its text is indented.
const QUOTED = 0;

// How many of the open containers the line is still in, and its text inside them.
function continued(line, containers) {
  let text = line;
  let depth = 0;
  for (const width of containers) {
    // A blank line stays in a list item, whatever its indent.
    const inside =
      width === QUOTED
        ? QUOTE.test(text)
        : !text.trim() || !text.slice(0, width).trim();
    if (!inside) break;
    text = width === QUOTED ? text.replace(QUOTE, "") : text.slice(width);
    depth++;
  }
  return { text, depth };
}

// How far the text of the list item that starts here is indented; undefined if none starts.
// `paragraph`: whether the text comes right under a paragraph.
function listItem(text, paragraph) {
  if (RULE.test(text) || (paragraph && UNDERLINE.test(text))) return undefined;
  const {
    mark = "",
    number = "1",
    gap = "",
    rest = "",
  } = LIST_ITEM.exec(text)?.groups ?? {};
  if (!mark || (rest && !gap)) return undefined;
  // Only an item with text, numbered 1 if at all, can end a paragraph.
  if (paragraph && (!rest || Number(number) !== 1)) return undefined;
  // From five spaces on, the item's text is a code block that starts after the first.
  return mark.length + (rest && gap.length < 5 ? gap.length : 1);
}

// The containers that start on the line, and the text inside them.
function started(line, paragraph) {
  const containers = [];
  let text = line;
  for (;;) {
    const quote = QUOTE.exec(text)?.[0];
    const width = quote
      ? quote.length
      : listItem(text, paragraph && containers.length === 0);
    if (width === undefined) return { containers, text };
    containers.push(quote ? QUOTED : width);
    text = text.slice(width);
  }
}

// The lines of the Commands run section that GitHub shows as text: no comments, no code blocks.
function commandsRun(body) {
  const lines = [];
  let inside = false;
  // Whether GitHub hides the text up to the next `-->`.
  let comment = false;
  // Whether Markdown is still in the HTML that a comment started; it ends with its container.
  let html = false;
  let containers = [];
  // The fence of the open code block.
  let fence = "";
  // Whether the last line was a paragraph's, so that this one can go on with it.
  let paragraph = false;
  for (const raw of body.split(/\r?\n/)) {
    let line = expandTabs(raw);
    let { text, depth } = continued(line, containers);
    const same = depth === containers.length;
    let code = same && fence !== "";
    html &&= same;
    if (code) {
      const mark = text.trim();
      const closes =
        !/^ {4}/.test(text) &&
        mark.startsWith(fence) &&
        !mark.replaceAll(fence.charAt(0), "");
      if (closes) fence = "";
    } else if (!html) {
      const below = paragraph && same;
      const start = started(text, below);
      text = start.text;
      fence = FENCE.exec(text)?.groups?.fence ?? "";
      code = fence !== "";
      html = COMMENT.test(text);
      const under = paragraph && start.containers.length === 0;
      paragraph =
        text.trim() !== "" &&
        !code &&
        !html &&
        !HEADING.test(text) &&
        !RULE.test(text) &&
        !(below && UNDERLINE.test(text)) &&
        (under || !/^ {4}/.test(text));
      // A paragraph goes on without the marks of its quotes and list items.
      if (!(under && paragraph))
        containers = [...containers.slice(0, depth), ...start.containers];
    }
    if (comment) {
      const end = line.indexOf("-->");
      if (end >= 0)
        ({ shown: line, open: comment } = withoutComments(
          line.slice(end + 3),
          true,
        ));
      else line = "";
    } else if (code) {
      line = "";
    } else {
      const before = line.slice(0, line.length - text.length);
      const { shown, open } = withoutComments(text, html);
      line = before + shown;
      comment = open;
    }
    // The rest of the line that ends a comment is HTML too.
    html &&= !text.includes("-->");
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
    const signs = name.match(/\S/g) ?? [];
    const named = new RegExp(
      signs.map((sign) => sign.replace(/\W/, "\\$&")).join(GAP),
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
