---
spec: docs/specs/projects-in-progress.md
---

# projects-in-progress: handoff

This repository is public: no secrets, addresses or account IDs here.

## Plan

Reviewed 2026-12-26 by the main session. One slice.

### Files, in order

1. `frontend/src/components/Work.test.tsx`: the `work-projects` AC-2 test counts 11 covers instead of 8 (both numbers). A new `describe("projects-in-progress")` has AC-1 to AC-3 with its own table of the three cards. `cardHrefs` and the `desktop-look` tests stay as they are.
2. `frontend/src/components/Work.tsx`: import the three covers, add `inProgress: Project[]` between `featured` and `others` with the exact text of the spec's table and one `GitHub` link each, and render its section between the two existing ones. "In progress" and "More projects" are each named by a visible heading inside the section: `<section className="projects" aria-labelledby="in-progress">` with `<h2 id="in-progress" className="sm-heading">`, and the same for "More projects" in place of its `aria-label`. Featured stays as it is.
3. `frontend/src/App.css`: one rule near `.projects`, so that the heading spans the grid (`grid-column: 1 / -1`) and has no bottom margin. The headings keep the `sm-heading` look of the preview Sam approved.
4. `frontend/src/assets/projects/`: `travel_map.jpg`, `chin_up.jpg` and `anime_notify.jpg`, already drawn.
5. `frontend/AGENTS.md`: a line under Specs.

### AC → test map

| AC   | Tier           | Proof                                                                                                   |
| ---- | -------------- | ------------------------------------------------------------------------------------------------------- |
| AC-1 | unit           | `Work.test.tsx`: regions by name, exact titles, order with `compareDocumentPosition`                    |
| AC-2 | unit           | `Work.test.tsx`: exact description, exact tools, and the full list of links (text and address) per card |
| AC-3 | unit           | `Work.test.tsx`: `getByRole("heading", { level: 2, name })` for both headings                           |
| AC-4 | live procedure | production build in Chromium at 1440px and 390px: 11 covers load, no sideways scroll                    |

### Risks

- Merging changes the live site, so it needs Sam's agreement.
- The Anime Notify card is best merged after that repository's README describes the app.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-l1s99n` |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: none. Slice 1 is the only slice.

Read: the spec.

Lessons: a cover is cropped to 16:9 from the top, so a map screenshot is taken at 16:9 to keep the map data credits in view.
