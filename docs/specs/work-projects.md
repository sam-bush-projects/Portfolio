---
status: implemented
phase: feature
packages: [root, frontend]
---

# New projects on the Work page

## Problem

The Work page doesn't show Sam's two current projects, `ai-bootstrap` and `job-alerts`. Its six existing cover images are also broken on the live site: `Work.tsx` points at `src/assets/projects/*.jpg`, a path that exists only on the Vite dev server. In production nginx answers it with `index.html` (checked 2026-12-25: `200 text/html` for all six). New cards built the same way would be broken too.

## Scope

In:

- a card each for Job Alerts and AI Bootstrap on `/work`;
- a cover image for each, in `frontend/src/assets/projects/`;
- all eight cover images imported in `Work.tsx`, so that Vite bundles them.

Out:

- **Project descriptions, a new card layout or other styling.** A later spec, if wanted.
- **The text, links and order of the existing six cards.** Unchanged.
- **The two project repositories.** Not touched.

## Behaviour

`/work` shows eight cards in this order: Portfolio Site, Job Alerts, AI Bootstrap, then the other five as today. The new cards use the same markup as the others: cover image, light button, dark GitHub button.

| Card         | Light button                                                                                        | Dark button (GitHub)                                |
| ------------ | --------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Job Alerts   | "Job Alerts" → `https://github.com/sam-bush-projects/job-alerts#readme`                             | `https://github.com/sam-bush-projects/job-alerts`   |
| AI Bootstrap | "AI Bootstrap" → `https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md` | `https://github.com/sam-bush-projects/ai-bootstrap` |

Every cover is imported (`import jobAlerts from "../assets/projects/job_alerts.jpg"`), so the build emits it under `/assets/` with a hashed name.

## Acceptance criteria

- ~~**AC-1:** Given the Work page, when it renders, then it shows eight cards, and the second and third have the light and dark links in the table above.~~ Replaced by AC-7 and AC-8 of [desktop-look](desktop-look.md).
- **AC-2:** Given the Work page, when it renders, then every cover image's `src` is the URL Vite gives for a file in `frontend/src/assets/projects/`, and no two cards share one. Proof: `frontend/src/components/Work.test.tsx`
- **AC-3:** Given a production build (`npm run build`, then `npm run preview`), when Chromium opens `/work`, then all eight cover images load (`naturalWidth` above 0). Live procedure, before the PR.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs        | What ships                                                        | Est. core lines |
| --- | ---------- | ----------------------------------------------------------------- | --------------- |
| 1   | AC-2, AC-3 | Walking skeleton: both cards, their covers and the image-path fix | 220             |

## Open questions

- Where does Job Alerts' light button go? Default: its README. `https://jobs.samuelbush.me/` answers 404 (only the API is deployed), so it isn't linked until the dashboard is live.
- What are the covers? Default: simple illustrations made for this page in the site's dark grey and yellow, because neither project has a public screen to capture.
- Fix the six broken images here too? Default: yes. It is the same line of each card, and the new cards need the same pattern.

## Decisions

- 2026-12-25: Spec approved with every default above, including the drawn covers and the fix for the six broken images, by the repo owner (Sam, on the decision card in the project thread).

## Dependencies

None.

## Results

- 2026-12-25, AC-3, cloud session (production build served by `vite preview`, Playwright Chromium): pass. `/work` shows eight covers, each served from `/assets/<name>-<hash>.jpg` with a `naturalWidth` between 542 and 1900.
