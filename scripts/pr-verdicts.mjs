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
// `Secur**ity** review :`, `<b>Security review</b>:`. The search allows tags instead of removing
// them first: CodeQL reads the removal as an incomplete HTML sanitizer.
const GAP = "(?:[\\s*_`~\\\\]|<[/!?a-z][^<>]*>)*";

const QUOTE = /^ {0,3}> ?/;
const LIST_ITEM =
  /^(?<mark> {0,3}(?:[-*+]|(?<number>\d{1,9})[.)]))(?<gap> *)(?<rest>.*)$/;
// The start of a code block. Later backticks make it inline code.
const FENCE = /^ {0,3}(?<fence>`{3,}(?!.*`)|~{3,})/;
// The names in the GitHub Flavored Markdown spec; `search` is only in newer CommonMark.
const TAG_NAMES =
  "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|" +
  "dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|" +
  "hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|" +
  "section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
// Only spaces: tabs are expanded, and Markdown reads a no-break space as text.
const BLANK = /^ *$/;
// What starts a block of HTML, and what is on its last line. Markdown is not read inside one.
const HTML_BLOCKS = [
  [
    // CodeQL wants a tab after a tag's name too, although `expandTabs` leaves none.
    /^ {0,3}<(?:script|pre|style|textarea)(?:[ \t\v\f>]|$)/i,
    /<\/(?:script|pre|style|textarea)>/i,
  ],
  // Only `-->` ends the block, although `--!>` ends the comment itself (`commentEnd`).
  [/^ {0,3}<!--/, "-->"],
  [/^ {0,3}<\?/, "?>"],
  [/^ {0,3}<![A-Z]/, ">"],
  [/^ {0,3}<!\[CDATA\[/i, "]]>"],
  [new RegExp(`^ {0,3}</?(?:${TAG_NAMES})(?:[ \\v\\f]|/?>|$)`, "i"), BLANK],
];
// A tag as Markdown reads one. What only looks like one, such as `<b `y>`, is text, and its backtick
// can start inline code.
const TAG =
  /<(?:\/[A-Za-z][A-Za-z\d-]*[ \v\f]*|[A-Za-z][A-Za-z\d-]*(?:[ \v\f]+[A-Za-z_:][\w:.-]*(?:[ \v\f]*=[ \v\f]*(?:[^ \v\f"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \v\f]*\/?)>/
    .source;
// Any other tag alone on its line starts one too, up to a blank line, but not in a paragraph.
const LONE_TAG = new RegExp(`^ {0,3}${TAG}[ \\v\\f]*$`);
// `---`, `* * *`: a line across the page, not list items.
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const HEADING = /^ {0,3}#{1,6}(?: |$)/;
// Right under a paragraph, this makes it a heading.
const UNDERLINE = /^ {0,3}(?:=+|-+) *$/;
// A comment mark, or what can hold one as text: an escape, inline code, a link in `<>` or other
// inline HTML. GitHub reads `<!x y>` in lower case as text.
const INLINE = new RegExp(
  [
    // Backticks that nothing closes are text, as a whole.
    /\\.|(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`)|`+/.source,
    TAG,
    /<[A-Za-z][A-Za-z\d.+-]{1,31}:[^ <>]*>|<[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z\d][A-Za-z\d.-]*>/
      .source,
    /<\?.*?\?>|<![A-Z]+ [^>]*>|<!\[(?:CDATA|cdata)\[.*?\]\]>|<!--/.source,
  ].join("|"),
  "g",
);

// The line with each tab as the spaces up to the next tab stop.
const expandTabs = (line) =>
  line
    .split("\t")
    .map((text, i, all) =>
      i < all.length - 1 ? text.padEnd(4 * (text.length >> 2) + 4) : text,
    )
    .join("");

// Where the text after a comment starts, or -1 if the comment goes on. `start`: where its content
// starts. The HTML standard ends a comment at `--!>` too, and reads `<!-->` as a whole comment.
function commentEnd(text, start) {
  const plain = text.indexOf("-->", Math.max(start - 2, 0));
  const bang = text.indexOf("--!>", start);
  if (bang >= 0 && (plain < 0 || bang < plain)) return bang + 4;
  return plain < 0 ? -1 : plain + 3;
}

// The Markdown text without its comments. Comment marks in inline code or a tag are text, and so is
// an escaped one, and a comment that does not end on its line.
function withoutComments(text) {
  let shown = "";
  let from = 0;
  INLINE.lastIndex = 0;
  for (let match = INLINE.exec(text); match; match = INLINE.exec(text)) {
    if (match[0] !== "<!--") continue;
    // Markdown itself needs a `-->`, and can show a comment that ends in `--->` as text.
    const end = text.indexOf("-->", match.index + 2);
    if (end < 0) break;
    if (end > match.index + 4 && text[end - 1] === "-") continue;
    shown += text.slice(from, match.index);
    from = commentEnd(text, match.index + 4);
    // A backtick inside the comment opens no code after it.
    INLINE.lastIndex = end + 3;
  }
  return shown + text.slice(from);
}

// A `place` is where a reader of HTML is, outside comments: "text", or a part of a tag. Once it is
// "unsure", nothing is hidden, so that no line is missed. This is the place after `char`, as the HTML
// standard reads tags: only a quote right after a `=` starts a value that can hold a `>`.
function placeAfter(place, char) {
  if (place === '"' || place === "'") return char === place ? "gap" : place;
  if (char === ">") return "text";
  const space = /[ \v\f\n]/.test(char);
  switch (place) {
    case "end tag":
      return "tag name";
    case "tag name":
      return space || char === "/" ? "gap" : place;
    case "gap":
      return space || char === "/" ? place : "name";
    case "name":
    case "after name":
      if (space) return "after name";
      if (char === "/") return "gap";
      return char === "=" ? "value" : "name";
    case "value":
      if (space) return place;
      return char === '"' || char === "'" ? char : "unquoted";
    case "unquoted":
      return space ? "gap" : place;
    default:
      return place;
  }
}

// The tags that GitHub shows as text.
const TAG_AS_TEXT =
  /^<\/?(?:iframe|noembed|noframes|plaintext|script|style|textarea|title|xmp)(?:[ \t\v\f>]|\/>|$)/i;

// The text a line of HTML shows, without tags and comments, whether its last comment is still open,
// and where the line leaves the reader. In a tag, `<!--` is not a comment.
function readHtml(text, place) {
  if (place === "unsure") return { shown: text, open: false, place };
  let shown = "";
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    const start = place === "text" && char === "<" ? text.slice(i, i + 13) : "";
    if (start.startsWith("<!--")) {
      const end = commentEnd(text, i + 4);
      if (end < 0) return { shown, open: true, place };
      i = end - 1;
      continue;
    }
    if (place !== "text") place = placeAfter(place, char);
    else if (TAG_AS_TEXT.test(start)) shown += char;
    else if (/^<[a-z]/i.test(start)) place = "tag name";
    else if (/^<\/[a-z]/i.test(start)) place = "end tag";
    else if (/^<[/!?]/.test(start)) place = "to >";
    else shown += char;
  }
  return { shown, open: false, place: placeAfter(place, "\n") };
}

// What a line's text sits in, outermost first: `QUOTED` for a quote, or for a list item how far its
// text is indented.
const QUOTED = 0;

// How many of the open containers the line is still in, and its text inside them.
// `empty`: whether the last one is a list item that has no text yet.
function continued(line, containers, empty) {
  let text = line;
  let depth = 0;
  for (const width of containers) {
    const indented = text.length >= width && BLANK.test(text.slice(0, width));
    // A blank line stays in a list item with text, whatever its indent.
    const blank =
      BLANK.test(text) && !(empty && depth === containers.length - 1);
    const inside = width === QUOTED ? QUOTE.test(text) : indented || blank;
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

// What ends the block of HTML that starts here; undefined if none starts.
// `paragraph`: whether the text comes right under a paragraph.
function htmlEnd(text, paragraph) {
  const end = HTML_BLOCKS.find(([start]) => start.test(text))?.[1];
  return end ?? (!paragraph && LONE_TAG.test(text) ? BLANK : undefined);
}

// The containers that start on the line, and the text inside them.
// `paragraph`: whether the line comes right under a paragraph.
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
  // Whether GitHub hides the text up to the end of a comment.
  let comment = false;
  // What ends the open block of HTML, which also ends with its container.
  let html;
  // Where the HTML so far leaves its reader: a tag can stay open past the end of the block.
  let place = "text";
  let containers = [];
  // Whether the last container is a list item that has no text yet.
  let empty = false;
  // The fence of the open code block.
  let fence = "";
  // Whether the last line was a paragraph's, so that this one can go on with it.
  let paragraph = false;
  for (const raw of body.split(/\r?\n/)) {
    let line = expandTabs(raw);
    let { text, depth } = continued(line, containers, empty);
    const same = depth === containers.length;
    empty &&= same && BLANK.test(text);
    let code = same && fence !== "";
    if (!same) html = undefined;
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
      empty ||= Boolean(start.containers.at(-1)) && BLANK.test(text);
      const under = paragraph && start.containers.length === 0;
      html = code ? undefined : htmlEnd(text, under && same);
      // The tags GitHub adds for Markdown end an open tag, but maybe not a quoted value.
      const added =
        !same || start.containers.length > 0 || (!html && !BLANK.test(text));
      if (added && place !== "unsure")
        place = place === '"' || place === "'" ? "unsure" : "text";
      paragraph =
        !BLANK.test(text) &&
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
      const end = code ? -1 : commentEnd(line, 0);
      comment = end < 0;
      line = comment ? "" : line.slice(end);
      if (html && !comment)
        ({ shown: line, open: comment, place } = readHtml(line, place));
      // The comment outlived its block of HTML. Then `-->` is only text, unless a tag holds it.
      else if (!comment) place = "unsure";
    } else if (code) {
      line = "";
    } else {
      const before = line.slice(0, line.length - text.length);
      let shown;
      if (html) ({ shown, open: comment, place } = readHtml(text, place));
      else shown = withoutComments(text);
      line = before + shown;
    }
    const heading = html ? null : /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === "Commands run";
    // GitHub may hide a line that is "unsure": it can contradict a verdict, but not be one.
    else if (inside) lines.push(place === "unsure" ? `? ${line}` : line);
    // The rest of the line that ends a block of HTML is HTML too.
    if (typeof html === "string" ? text.includes(html) : html?.test(text))
      html = undefined;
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
    const signs = (name.match(/\S/g) ?? []).map((sign) =>
      sign.replace(/\W/, "\\$&"),
    );
    const named = new RegExp(signs.join(GAP), "i");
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
