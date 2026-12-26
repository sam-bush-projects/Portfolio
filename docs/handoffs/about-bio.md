---
spec: docs/specs/about-bio.md
---

# about-bio: handoff

This repository is public: no secrets, addresses or account IDs here.

## Plan

Reviewed 2026-12-26 by the main session. The planner had no questions.

### AC → test map

| AC   | Tier | Test file                                | Test                                                                                               |
| ---- | ---- | ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| AC-1 | unit | `frontend/src/components/About.test.tsx` | The level-2 heading and the three paragraphs beside "BIO" equal the spec's text                    |
| AC-2 | unit | `frontend/src/components/About.test.tsx` | "proud graduate", "jQuery", "AngularJS" and "avid traveler" are nowhere on the page (case ignored) |

### Files, in order

1. `frontend/src/components/About.test.tsx`: `describe("about-bio")` with its own `afterEach(cleanup)`; `describe("desktop-look")` stays as it is.
2. `frontend/src/components/About.tsx`: the line under the title and the three paragraphs.
3. `frontend/src/App.css`: `.about-info .bio p + p { margin-top: 1rem; }`, because `index.css` resets paragraph margins.
4. `frontend/AGENTS.md`: the spec in its Specs list.

### Risks

- jsdom can't show the gap between paragraphs: look at `/about` at phone and desktop width.
- It changes the live site, so queueing needs the human's agreement.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-ov1vtl` |     |

## Next session

Start line: none. This spec has one slice.

Read: nothing.

Lessons: none.
