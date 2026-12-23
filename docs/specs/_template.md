---
status: draft
phase: <harness | feature>
packages: [<root | frontend | backend>]
---

# <Title>

## Problem

What is wrong or missing today, and who it affects. One short paragraph.

## Scope

In:

- what this spec delivers.

Out:

- what it doesn't deliver, and where each item goes instead (another spec, a later layer, an issue).

## Behaviour

How it works once done: commands, routes, UI, files, with concrete names and values.

## Acceptance criteria

- **AC-1:** Given <state>, when <action>, then <observable result>. Proof: `<path/to/test file>`
- **AC-2:** Given <failure state>, when <action>, then <observable error>. Proof: `<path/to/test file>`
- **AC-3:** Given <something only a live system shows>, when <exact command>, then <expected output>. Live procedure.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs        | What ships                                                    | Est. core lines |
| --- | ---------- | ------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2 | Walking skeleton: <the thinnest path that touches every part> | <n>             |
| 2   | AC-3       | <what the next PR adds>                                       | <n>             |

## Open questions

- <Question>? Default: <answer used unless a human decides otherwise>.

## Decisions

- <YYYY-MM-DD>: <decision, and who made it>.

## Dependencies

- <specs or PRs this needs first>.

## Results

Live-procedure results, recorded while implementing (or after merge), with the date and environment.
