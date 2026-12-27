---
status: implemented
phase: feature
packages: [root, frontend]
---

# Desktop look

## Problem

On a desktop screen the site looks unfinished. Styles left over from the Vite starter in `frontend/src/index.css` hold every page in a 1126px column with grey bands on each side, and turn headings near-black for visitors whose system is in light mode. The pages are hidden behind a Menu button that floats off-center, Work is one column of small cards, and About centers long paragraphs over a busy picture. The site is meant for recruiters, who need Sam's role, projects and contact details quickly.

## Scope

In:

- a shared look for Home, About, Work, Contact and the code of conduct: full width, left-aligned, darkened artwork, top bar;
- buttons on Home and Contact, and the phone number off the site;
- three featured projects and a smaller grid on Work, with a description of each;
- short job entries, the SecurityMetrics job and a real photo on About;
- a public resume to download.

Out:

- **The blog's own styles and post pages.** The blog specs. This spec only removes the blog's temporary full-width rule once the shared one lands.
- **Removing the phone number from git history.** That needs a history rewrite, which this repo doesn't allow without approval.
- **A contact form.** Not planned; it needs a backend and spam handling.

## Behaviour

**Shared.** Content sits in a column of at most 1200px on a full-width page. Headings are white with the accent word in `#eece1a`, whatever the visitor's system colour scheme. Artwork stays as the page background under a `#18181c` overlay that is darkest behind text; cards are `#2b2b30`. The browser tab says "Samuel Bush" instead of "frontend".

**Navigation.** From 900px wide, a fixed top bar shows Home, About, Work, Blog and Contact, with the current page marked. Below 900px the Menu button stays, with the same five links.

**Home.** Name, role, then "See my work" (`/work`) and "Contact me" (`/contact`) buttons, then LinkedIn and GitHub.

**Contact.** An "Email me" button (`mailto:`) with the address readable beside it, and a LinkedIn button. No phone number.

**Work.** Job Alerts, AI Bootstrap and the IEEE paper come first as large cards. The other five follow in a grid of three columns on desktop and one on a phone. Each card has a title, a one-line description, the tools used, and its two existing links.

**About.** Photo beside the bio. Then Experience, newest first, with SecurityMetrics on top and two to four bullets per job, and a separate Education section. Career facts come from Sam's LinkedIn profile, as supplied by Sam.

**Resume.** `/files/Samuel_Bush_Resume.pdf`, linked as "Download resume" on Home and "Resume" in the top bar and the phone menu.

## Acceptance criteria

- **AC-1:** Given a 1440px wide window, when each of `/`, `/about`, `/work` and `/contact` opens, then `main` is 1440px wide and the page doesn't scroll sideways; at 390px it doesn't scroll sideways either. Proof: `playwright/tests/desktop-look.spec.ts`
- **AC-2:** Given a system in light mode and one in dark mode, when each of those pages opens, then the `h1` colour is `rgb(255, 255, 255)` in both. Proof: `playwright/tests/desktop-look.spec.ts`
- **AC-3:** Given a 1440px wide window, when a page opens, then the five links are visible without a click, the current page's link has `aria-current="page"`, and there is no Menu button. Proof: `playwright/tests/desktop-look.spec.ts`
- **AC-4:** Given a 390px wide window, when a page opens, then the bar's links are hidden and the Menu button opens a menu with the same five links. Proof: `playwright/tests/desktop-look.spec.ts`
- **AC-5:** Given Home, when it renders, then "See my work" links to `/work` and "Contact me" to `/contact`. Proof: `frontend/src/components/Home.test.tsx`
- **AC-6:** Given Contact, when it renders, then it has a `mailto:` link and a LinkedIn link, and no phone number or `tel:` link. Proof: `frontend/src/components/Contact.test.tsx`
- **AC-7:** Given Work, when it renders, then Job Alerts, AI Bootstrap and the IEEE paper are the featured cards, in that order, and the other five follow. Proof: `frontend/src/components/Work.test.tsx`
- **AC-8:** Given Work, when it renders, then each of the eight cards has a title, a description, at least one tool, and the links it has today. Proof: `frontend/src/components/Work.test.tsx`
- **AC-9:** Given About, when it renders, then the jobs are in date order, newest first, SecurityMetrics is first and the only one marked "Present", and each job has two to four bullets. Proof: `frontend/src/components/About.test.tsx`
- **AC-10:** Given About, when it renders, then the degree is under an Education heading and not among the jobs. Proof: `frontend/src/components/About.test.tsx`
- **AC-11:** Given Home and the navigation, when they render, then each has a link to `/files/Samuel_Bush_Resume.pdf`, and that file exists in `frontend/public/files/`. Proof: `frontend/src/components/Resume.test.tsx`
- **AC-12:** Given the resume PDF, when a human reads it before the PR merges, then it shows no phone number and no home address. Live procedure.
- **AC-13:** Given a 390px wide window, when any page opens, then the background behind the page is `rgb(24, 24, 28)`, the footer's colour, so the strip a phone paints behind its gesture bar matches the footer. Proof: `playwright/tests/desktop-look.spec.ts`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                    | What ships                                                                      | Est. core lines |
| --- | ---------------------- | ------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: full width, heading colours, darkened artwork and the top bar | 350             |
| 2   | AC-5, AC-6             | Buttons on Home and Contact; phone number removed                               | 120             |
| 3   | AC-7, AC-8             | Featured projects, grid and descriptions on Work                                | 350             |
| 4   | AC-9, AC-10            | Job bullets, SecurityMetrics, Education and the photo on About                  | 300             |
| 5   | AC-11, AC-12           | Resume download                                                                 | 80              |
| 6   | AC-13                  | Dark background behind every page, no grey strip on phones                      | 10              |

Slices 1 to 3 need nothing more from Sam. Slice 4 waits for the career facts and the photo, and slice 5 for the resume PDF.

## Open questions

- What replaces AC-1 of [work-projects](work-projects.md), which fixes the order of all eight cards? Default: AC-7 and AC-8 here. Its test is updated in slice 3, and its criterion is struck through with a pointer to this spec.
- Where does the top bar turn into the Menu button? Default: 900px.
- What if no photo arrives? Default: keep the current portrait and ship the rest of slice 4.

## Decisions

- 2026-12-25: Direction agreed with the repo owner (Sam, in the project thread): made for recruiters, artwork kept but darkened, full width, top bar on desktop, blog in the same style, shorter job history, resume button, three featured projects, no phone number, real photo.
- 2026-12-25: Spec approved with every default above by the repo owner (Sam, on the decision card in the project thread).
- 2026-12-26: AC-13 and slice 6 added and approved by the repo owner (Sam, on the decision card in the project thread), after a phone screenshot showed a grey strip under the footer.

## Dependencies

- The blog look PR, for the blog's side of the shared style.

## Results

- 2026-12-25, AC-12, the repo owner (Sam, in the project thread): pass. Sam was asked to open the resume PDF published here and confirm that it shows no phone number and no home address, and confirmed it. It shows the city and an email address.
- 2026-12-27, AC-12, the resume replaced: the repo owner (Sam, in the project) was told the PDF shows the city and email but no phone number or home address, was asked if everything in it is right to publish, and after a last edit (summary removed) answered "yeah looks good". A text search and a look at the page also found no phone number and no street address.
