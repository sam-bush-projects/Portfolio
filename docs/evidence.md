# Evidence for recommendations

What a recommendation rests on, so the owner can tell a measured or documented choice from the agent's judgment. It applies to the open questions of a spec and of a plan. A review finding also names its basis.

Spec: [evidence-based-recommendations](specs/evidence-based-recommendations.md).

## Basis labels

Give each option one or more labels, separated by commas.

| Label      | Means                                                 | A valid source                                                                            |
| ---------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `data`     | Measured in this repo or its GitHub history.          | A command in backticks that reproduces it, or a repo path with a line, in backticks.      |
| `practice` | An official guide or named standard for the tool.     | An `https://` link to the vendor's docs or the standard. Not a blog post or forum answer. |
| `trend`    | Where the industry is moving: survey, radar, report.  | An `https://` link and the source's date (`YYYY-MM`).                                     |
| `judgment` | The agent's reasoning, with no data, guide or survey. | None. The Evidence cell gives the reasoning.                                              |

- Cite only what you read. Never give a source or a date from memory. Open each link before citing it.
- When the recommended option is `judgment` only, the ask says: `No data, guide or survey behind this; it is judgment.`

## Options table

Each open question is a bullet that starts with `- ` at the start of a line, then a table with these four columns. Exactly one row is marked `(recommended)`, and it is the bullet's default. Write `\|` for a pipe inside a cell.

```markdown
- **How long do we keep X?** Default: A.

  | Option                   | Basis    | Evidence                         | Source                              |
  | ------------------------ | -------- | -------------------------------- | ----------------------------------- |
  | **A. ... (recommended)** | data     | What was counted, and the value. | `grep -c "AC-" docs/specs/hooks.md` |
  | B. ...                   | practice | What the guide says.             | https://docs.github.com/en/actions  |
```

A spec with no open questions writes `None open.` on its own line, with or without a bullet. The template's guide text may stay above it. A list, a heading, a table, a `default:` or a line that ends in `?` above it still fails, because it may be a question.

## Freshness

- A spec's frontmatter has `evidence-date: YYYY-MM-DD`, the day its sources were read.
- A `trend` source may be at most `Trend source max age` months (`AGENTS.md` Limits) older than that date. With several dates in the Source cell, the oldest counts. Dates inside links or backticks don't count.
- Ages are compared with `evidence-date`, not today, so the check gives the same answer on any day.

## What the check covers

`npm run check` runs `harness/spec-evidence.js` on each spec's open questions: the table and its columns, one `(recommended)` row, known labels, the source each label needs, and the age of trend sources. Questions in another form (numbered, or only plain text) fail. Text above the first bullet is not checked.

- It reaches no live service, so it can't tell that a link loads or says what the row claims.
- The reviewer checks each new option: it reads repo sources and compares the default with the `(recommended)` row. It can't open links.
- Older specs are exempt by name (`LEGACY_NO_EVIDENCE`) until next changed.
