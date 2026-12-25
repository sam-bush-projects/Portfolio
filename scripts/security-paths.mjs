// Matching rules for the list of paths whose changes need a security review.

export const LIST = ".github/security-paths.txt";

/** The globs in the list; blank lines and `#` comments are ignored. */
export function parsePatterns(text) {
  const lines = text.split("\n").map((line) => line.trim());
  return lines.filter((line) => line !== "" && !line.startsWith("#"));
}

// Not `path.matchesGlob`: its `**` skips names that start with a dot.
function toRegExp(glob) {
  const source = glob.replace(/\*\*\/|\*\*|[*?]|[\\^$.+()[\]{}|]/g, (token) => {
    if (token === "**/") return "(?:.*/)?";
    if (token === "**") return ".*";
    if (token === "*") return "[^/]*";
    return token === "?" ? "[^/]" : `\\${token}`;
  });
  return new RegExp(`^${source}$`, "s");
}

// Files /security-review has nothing to say about: Markdown, and tests. GitHub and
// Claude Code run a file under `.github/` or `.claude/` whatever its name, so those count.
function isExempt(path) {
  if (path.endsWith(".md")) return true;
  return (
    !/^\.(github|claude)\//.test(path) && /\.(test|spec)\.[^/]*$/.test(path)
  );
}

/** The paths (repo-relative, `/`-separated) that need a security review, in order. */
export function sensitivePaths(paths, patterns) {
  const globs = patterns.map(toRegExp);
  return paths.filter(
    (path) => !isExempt(path) && globs.some((glob) => glob.test(path)),
  );
}
