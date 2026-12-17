// A small POSIX-shell word splitter for the Claude Code guard hooks.
// It understands quotes, backslashes, command separators, redirections and
// brace expansion: enough to catch accidents, not a full shell. Hooks are not
// a security boundary (docs/specs/hooks.md).
"use strict";

const path = require("node:path");

const SEPARATORS = new Set([";", "&&", "||", "|", "&", "\n", "(", ")", "|&"]);

/**
 * Split a command line into tokens.
 * A word token is {type: "word", value, pattern}:
 *   value   - the word with quotes and backslashes removed;
 *   pattern - the same word with every quoted or escaped character prefixed by
 *             a backslash, so unquoted glob and brace characters stay special.
 * Operator tokens are {type: "sep"} and {type: "redir"}.
 */
function tokenize(command) {
  if (typeof command !== "string") {
    throw new TypeError(`command must be a string, got ${typeof command}`);
  }
  const tokens = [];
  let value = "";
  let pattern = "";
  let inWord = false;
  let i = 0;

  const literal = (ch) => {
    value += ch;
    pattern += /[\\*?[\]{},]/.test(ch) ? `\\${ch}` : ch;
    inWord = true;
  };
  const special = (ch) => {
    value += ch;
    pattern += ch;
    inWord = true;
  };
  const endWord = () => {
    if (inWord) tokens.push({ type: "word", value, pattern });
    value = "";
    pattern = "";
    inWord = false;
  };

  while (i < command.length) {
    const ch = command[i];
    const two = command.slice(i, i + 2);

    if (ch === "'") {
      const end = command.indexOf("'", i + 1);
      const stop = end === -1 ? command.length : end;
      for (const c of command.slice(i + 1, stop)) literal(c);
      inWord = true;
      i = stop + 1;
    } else if (ch === '"') {
      i += 1;
      inWord = true;
      while (i < command.length && command[i] !== '"') {
        if (command[i] === "\\" && /["\\$`\n]/.test(command[i + 1] ?? "")) {
          if (command[i + 1] !== "\n") literal(command[i + 1]);
          i += 2;
        } else {
          literal(command[i]);
          i += 1;
        }
      }
      i += 1;
    } else if (ch === "\\") {
      if (command[i + 1] === "\n") {
        i += 2;
      } else {
        if (i + 1 < command.length) literal(command[i + 1]);
        i += 2;
      }
    } else if (ch === " " || ch === "\t") {
      endWord();
      i += 1;
    } else if (ch === "#" && !inWord) {
      const end = command.indexOf("\n", i);
      i = end === -1 ? command.length : end;
    } else if (["&&", "||", "|&"].includes(two)) {
      endWord();
      tokens.push({ type: "sep", value: two });
      i += 2;
    } else if (
      /^[0-9]?(>>|>&|&>|<<|<&|>|<)/.test(command.slice(i)) &&
      !inWord
    ) {
      const op = /^[0-9]?(>>|>&|&>|<<|<&|>|<)/.exec(command.slice(i))[0];
      tokens.push({ type: "redir", value: op });
      i += op.length;
    } else if (/[<>]/.test(ch)) {
      endWord();
      const op = /^(>>|>&|>|<<|<&|<)/.exec(command.slice(i))[0];
      tokens.push({ type: "redir", value: op });
      i += op.length;
    } else if (SEPARATORS.has(ch)) {
      endWord();
      tokens.push({ type: "sep", value: ch });
      i += 1;
    } else {
      special(ch);
      i += 1;
    }
  }
  endWord();
  return tokens;
}

const WRAPPERS = new Set([
  "command",
  "builtin",
  "exec",
  "nohup",
  "time",
  "sudo",
]);

/** Strip assignments and wrapper commands; return the argv that runs. */
function unwrap(argv) {
  let i = 0;
  for (;;) {
    while (i < argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i += 1;
    const cmd = argv[i];
    if (cmd === undefined) return [];
    const base = path.basename(cmd);
    if (WRAPPERS.has(base)) {
      i += 1;
      while (argv[i]?.startsWith("-")) i += 1;
    } else if (base === "env") {
      i += 1;
      while (
        i < argv.length &&
        (argv[i].startsWith("-") || argv[i].includes("="))
      ) {
        i += 1;
      }
    } else {
      return [base, ...argv.slice(i + 1)];
    }
  }
}

/** The simple commands of a command line: arrays of word tokens. */
function simpleCommands(command) {
  const commands = [[]];
  for (const token of tokenize(command)) {
    if (token.type === "sep") commands.push([]);
    else if (token.type === "word") commands[commands.length - 1].push(token);
  }
  return commands.filter((words) => words.length > 0);
}

/** Every word token of a command line, redirection targets included. */
function allWords(command) {
  return tokenize(command).filter((token) => token.type === "word");
}

/** Index of the brace that closes the one at `open`, honouring escapes. */
function closingBrace(pattern, open) {
  let depth = 0;
  for (let i = open; i < pattern.length; i += 1) {
    if (pattern[i] === "\\") {
      i += 1;
    } else if (pattern[i] === "{") {
      depth += 1;
    } else if (pattern[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Split a brace body on its top-level, unescaped commas. */
function braceParts(body) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === "\\") i += 1;
    else if (body[i] === "{") depth += 1;
    else if (body[i] === "}") depth -= 1;
    else if (body[i] === "," && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}

/** Bash-style brace expansion of a pattern ({a,b} only; capped at 256 results). */
function expandBraces(pattern, limit = 256) {
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === "\\") {
      i += 1;
      continue;
    }
    if (pattern[i] !== "{") continue;
    const close = closingBrace(pattern, i);
    if (close === -1) return [pattern];
    const parts = braceParts(pattern.slice(i + 1, close));
    if (parts.length < 2) continue;
    const head = pattern.slice(0, i);
    const tail = pattern.slice(close + 1);
    const out = [];
    for (const part of parts) {
      for (const expanded of expandBraces(head + part + tail, limit)) {
        out.push(expanded);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }
  return [pattern];
}

/** True if the pattern has an unescaped glob character. */
function hasGlob(pattern) {
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === "\\") i += 1;
    else if ("*?[".includes(pattern[i])) return true;
  }
  return false;
}

/** Remove the escaping backslashes from a pattern. */
function unescape(pattern) {
  return pattern.replace(/\\(.)/g, "$1");
}

/** Split a pattern on unescaped `sep` characters. */
function splitPattern(pattern, sep) {
  const parts = [];
  let current = "";
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === "\\") {
      current += pattern.slice(i, i + 2);
      i += 1;
    } else if (pattern[i] === sep) {
      parts.push(current);
      current = "";
    } else {
      current += pattern[i];
    }
  }
  parts.push(current);
  return parts;
}

/** A RegExp for one path segment of a glob pattern. */
function segmentRegExp(segment) {
  let source = "";
  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    if (ch === "\\") {
      source += (segment[i + 1] ?? "").replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
      i += 1;
    } else if (ch === "*") {
      source += "[^/]*";
    } else if (ch === "?") {
      source += "[^/]";
    } else if (ch === "[") {
      const end = segment.indexOf("]", i + 2);
      if (end === -1) {
        source += "\\[";
      } else {
        let body = segment.slice(i + 1, end).replace(/\\/g, "\\\\");
        if (body.startsWith("!")) body = `^${body.slice(1)}`;
        source += `[${body}]`;
        i = end;
      }
    } else {
      source += ch.replace(/[.+^${}()|\\/-]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

module.exports = {
  unwrap,
  tokenize,
  simpleCommands,
  allWords,
  expandBraces,
  hasGlob,
  unescape,
  splitPattern,
  segmentRegExp,
};
