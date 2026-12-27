---
status: implemented
phase: feature
packages: [root, frontend]
evidence-date: 2026-12-26
---

# Projects in progress on the Work page

## Problem

The Work page doesn't show the three projects Sam started most recently: Travel Map, Chin Up and Anime Notify. None is finished, so listing them beside finished work without saying so would mislead a recruiter who opens the repository.

## Scope

In:

- an "In progress" section on `/work` with a card for each of the three;
- a cover image for each, in `frontend/src/assets/projects/`;
- a visible "More projects" heading above the existing grid, so that it doesn't read as in progress.

Out:

- **The existing eight cards.** Their text, links and order stay as they are.
- **A link to the Job Alerts dashboard.** It is live, but it is a signed-in page of Sam's own watches. A later change, if wanted.
- **Blog posts about these projects.** The thread that writes the blog posts.
- **The three project repositories.** Not touched.

## Behaviour

`/work` shows Featured projects, then "In progress", then "More projects". The new section uses the existing card and grid: three columns on desktop, one on a phone. Each new card has one link, "GitHub".

| Card         | Description                                                                                                                                        | Tools                                | GitHub link                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------- |
| Travel Map   | An early prototype of a map that starts dark and clears along the path you travelled. It will read Google Timeline exports without uploading them. | TypeScript, MapLibre GL, WebGL, Vite | `https://github.com/sam-bush-projects/travel-map`   |
| Chin Up      | A party guessing game for your phone: hold it to your forehead, hear the clues, and tilt to answer. The game is still to be built.                 | TypeScript, Vite, Cloudflare         | `https://github.com/sam-bush-projects/chin-up`      |
| Anime Notify | A phone app that will tell you when a new subtitled episode of a show you follow is due. Just started.                                             | TypeScript, Claude Code              | `https://github.com/sam-bush-projects/anime-notify` |

Travel Map's cover is a screenshot of its prototype, which replays a made-up journey. It keeps the map data credits in view. The other two covers are drawn in the style of the Job Alerts cover.

## Acceptance criteria

- **AC-1:** Given the Work page, when it renders, then a region named "In progress" holds Travel Map, Chin Up and Anime Notify, in that order, after Featured projects and before "More projects". Proof: `frontend/src/components/Work.test.tsx`
- **AC-2:** Given the Work page, when it renders, then each of the three cards has the description, the tools and the one GitHub link in the table above. Proof: `frontend/src/components/Work.test.tsx`
- **AC-3:** Given the Work page, when it renders, then "In progress" and "More projects" are visible level 2 headings. Proof: `frontend/src/components/Work.test.tsx`
- **AC-4:** Given a production build (`npm run build`, then `npm run preview`), when Chromium opens `/work` at 1440px and 390px wide, then all eleven covers load (`naturalWidth` above 0) and the page doesn't scroll sideways. Live procedure, before the PR.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                    | What ships                                                      | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the section, its three cards and their covers | 240             |

## Open questions

- **Which of the three projects go on the page?** Default: A.

  | Option                                         | Basis    | Evidence                                                                                                                    | Source |
  | ---------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. All three, as in progress (recommended)** | judgment | Sam asked for any new projects. The heading and descriptions say how far each one is.                                       |        |
  | B. Travel Map only                             | judgment | It is the only one with something to see. The other two repositories hold only the development setup, which may look empty. |        |

## Decisions

- 2026-12-26: Spec approved with option A, all three projects, by the repo owner (Sam, on the decision card in the project thread).

## Dependencies

- `anime-notify`'s README still describes the ai-bootstrap template. Its own `template-setup` spec, slice 2, replaces it. The card is best merged after that, because it links there.
- The test of AC-2 in [work-projects](work-projects.md) counts eight covers; it changes to eleven. The criterion itself is unchanged.

## Results

- 2026-12-26, AC-4, cloud session (production build served by `vite preview`, Playwright Chromium): pass. At 1440px and at 390px, `/work` shows eleven covers, all loaded with a `naturalWidth` between 542 and 1900, and the page doesn't scroll sideways. "In progress" and "More projects" are both visible.
