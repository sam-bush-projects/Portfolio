---
status: implemented
phase: feature
packages: [root, frontend]
evidence-date: 2026-12-27
---

# Clickable images on the Work page

## Problem

On the Work page, only the small text links at the bottom of a card open a project. The cover image is the biggest thing on the card, and clicking it does nothing.

## Scope

In:

- on `/work`, the cover image of each of the eleven cards is a link to the project.

Out:

- **The text links, descriptions, tools, covers and order of the cards.** Unchanged.
- **Making the whole card or its title clickable.** A later spec, if wanted.
- **A link to the Job Alerts dashboard or to Chin Up's test site.** See Open questions.

## Behaviour

Clicking a cover opens the same address as the card's first text link, in the same tab, as the text links do.

| Card                         | The image opens                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| Job Alerts                   | `https://github.com/sam-bush-projects/job-alerts#readme`                           |
| AI Bootstrap                 | `https://github.com/sam-bush-projects/ai-bootstrap/blob/main/docs/harness-plan.md` |
| IEEE Publication             | `https://ieeexplore.ieee.org/document/9249188`                                     |
| Travel Map                   | `https://github.com/sam-bush-projects/travel-map`                                  |
| Chin Up                      | `https://github.com/sam-bush-projects/chin-up`                                     |
| Anime Notify                 | `https://github.com/sam-bush-projects/anime-notify`                                |
| Portfolio Site               | `https://www.samuelbush.me`                                                        |
| Sentiment Analysis with CUDA | `files/Graduate_Project.pdf`                                                       |
| Stable Marriage Algorithm    | `https://www.overleaf.com/read/ytkvgbhtnvqx`                                       |
| Two-Wheeled Robot            | `https://www.overleaf.com/read/kbtnkkmmsjkz`                                       |
| Dimension Reduction          | `https://github.com/sbush92/Dimension-Reduction`                                   |

The image link repeats a text link, so it is left out of the tab order and hidden from screen readers (`tabIndex={-1}`, `aria-hidden`). Keyboard and screen-reader users keep the named text link and don't meet each address twice. The cards look the same as today, except that the image brightens slightly under the mouse.

## Acceptance criteria

- **AC-1:** Given the Work page, when it renders, then the cover of each of the eleven cards is inside a link whose address is the one in the table above. Proof: `frontend/src/components/Work.test.tsx`
- **AC-2:** Given the Work page, when it renders, then each image link is out of the tab order and hidden from screen readers, and a text link on the same card has the same address. Proof: `frontend/src/components/Work.test.tsx`
- **AC-3:** Given a production build (`npm run build`, then `npm run preview`), when Chromium opens `/work` at 1440px and 390px wide, then the link under the middle of each of the eleven covers has that card's address, each cover is the same size as before the change, and the page doesn't scroll sideways. Live procedure, before the PR.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs              | What ships                                                    | Est. core lines |
| --- | ---------------- | ------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the image links, their styles and the tests | 170             |

## Open questions

- **Where do the images of Job Alerts and Chin Up go?** Default: A.

  | Option                                          | Basis    | Evidence                                                                                                                                                                         | Source |
  | ----------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. Their GitHub pages (recommended)**         | judgment | The Job Alerts dashboard needs a sign-in, so a visitor would be stopped at the login. Chin Up runs only at a test address, and the card says that the game is still to be built. |        |
  | B. The running apps, `jobs.` and `chinup-test.` | judgment | They are the closest to "the actual thing", but a recruiter would meet a login page and an unfinished test build.                                                                |        |

## Decisions

- 2026-12-27: Spec approved with option A, and putting it live once every check is green, by the repo owner (Sam, on the decision card in the project thread).

## Dependencies

None.

## Results

- 2026-12-27, AC-3, cloud session (production build served by `vite preview`, Playwright Chromium): pass. At 1440px and at 390px, the link under the middle of each of the eleven covers has the address in the table, every cover has the same size as on `master`, and the page doesn't scroll sideways. Full-page screenshots before and after are identical.
