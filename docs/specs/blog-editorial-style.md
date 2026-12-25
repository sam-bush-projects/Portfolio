---
status: implemented
phase: feature
packages: [frontend, backend]
---

# Editorial style for the blog

> The look described here was replaced by [blog-post-pages](blog-post-pages.md). AC-3, AC-4 and AC-5 still hold.

## Problem

The Blog page sets white centred text in grey boxes over a stock photo of app icons. The title is hard to read against the photo, every post looks equally important, and on a 390 px phone the page is wider than the screen (476 px), so it scrolls sideways. The oldest post comes first. The repo owner wants it to look modern, like wired.com.

## Scope

In:

- the look of `/blog`: a black-on-white magazine layout with a lead story, large serif headlines, thin rules and square corners;
- the Menu button, its dropdown and the footer in matching black and white while `/blog` is open;
- two open-licence fonts, bundled with the site;
- newest post first.

Out:

- **The other pages.** They keep their look; restyling them is a later spec.
- **Wired's logo, fonts, photos or text.** Its typefaces are proprietary, so this uses similar open ones.
- **Categories, bylines, dates and images on posts.** The `blog_posts` table has only a title and content. Adding them is a later spec for `backend` and `frontend`.
- **A page per post.** Posts stay in full on `/blog`; a `/blog/:id` route is a later spec.
- **Page size and the shape of the API's answer.** Unchanged.

## Behaviour

- **Masthead:** "TechBlog" in large serif type at the left, the greeting in small monospace type beside it, and a 6 px black rule below.
- **Stories:** the first post on each page is the lead, across the full width with the largest headline and its text beside it. The next two share a row, and the rest sit three to a row. When only two are left for the last row, they share it. Thin grey rules separate stories. There are no boxes, shadows or background photo.
- **Order:** `GET /blog` returns posts by `id`, highest first. Posts have no date, and a new post is added at the end of `seed.sql`, so the highest `id` is the newest. The page shows posts in the order the API returns them.
- **Smaller screens:** at 900 px and below, two columns with the lead stacked; at 600 px and below, one column.
- **Page buttons:** black-bordered squares at least 44 px wide and high. The current page is black with a white number. Keyboard focus shows a blue outline.
- **Status messages:** loading, error and empty texts keep their wording, in black serif type on white.
- **Fonts:** Source Serif 4 for headlines and text, IBM Plex Mono for small labels. They come from the `@fontsource-variable/source-serif-4` and `@fontsource/ibm-plex-mono` packages (OFL-1.1) and are served from the site itself, never from a font service. Georgia and the system monospace font are the fallbacks.
- **Where it lives:** `frontend/src/components/Blog.css`, imported by `Blog.tsx`. The blog rules in `App.css` and `blog_background.jpg` are removed. Page-wide rules are scoped with `body:has(#blog)`, so they apply only while the Blog page is shown. The colours are custom properties in `Blog.css` and not in `theme.ts`, because the MUI theme is the dark one the other pages use.

## Acceptance criteria

- ~~**AC-1:** Given the fixture posts and a 1440 px wide window, when `/blog` loads, then the page background is white, the title and post text are black or near-black, `#blog` has no background image, and the first headline is set in Source Serif 4 loaded from the site's own origin; and given `/api/blog` answers with status 500 instead, then "Error loading blog posts: Request failed with status 500" shows in black on white, with no stories or page buttons.~~ Replaced: [blog-post-pages](blog-post-pages.md); its AC-1 checks the dark look that replaced black on white, and its tests keep the status 500 check.
- ~~**AC-2:** Given the fixture posts and a 1440 px wide window, when `/blog` loads, then Post 1 spans the full width of the story area with the largest headline, Posts 2 and 3 share the next row, and Posts 4, 5 and 6 share the row after.~~ Replaced: [blog-post-pages](blog-post-pages.md); the lead story went with the magazine look; its AC-1 checks the three-column cards.
- **AC-3:** Given the fixture posts and a 390 px wide window, when `/blog` loads, then all 6 posts are in one column and the page doesn't scroll sideways. Proof: `playwright/tests/blog-editorial-style.spec.ts`
- **AC-4:** Given `/blog` is open, when the reader goes to Home through the menu, then the page background, the Menu button colour and the footer colour are the same as when Home is opened directly. Proof: `playwright/tests/blog-editorial-style.spec.ts`
- **AC-5:** Given `schema.sql` and `seed.sql` are loaded, when `GET /blog` is called, then the 11 posts come back in descending `id` order, from "Time to renew my CompTIA certs again" to "The Genesis: Why Start a Blog?". Proof: `backend/test-int/seed.int.test.js`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs              | What ships                                        | Est. core lines |
| --- | ---------------- | ------------------------------------------------- | --------------- |
| 1   | AC-3, AC-4, AC-5 | Walking skeleton: the whole restyle, newest first | 390             |

It stays one slice, though it touches both packages: a half-restyled page would go live on merge, and the order is a one-line query change the lead story depends on. The repo owner asked for both in one PR.

## Open questions

- Restyle only the blog, or the whole site? Default: only the blog, as asked.

## Decisions

- 2026-12-25: Spec and design approved from the mockup by the repo owner (Sam, in the blog-restyle thread, on the decision card), with the newest post first and one PR.
- 2026-12-25: The order is set in the API's query, not in the page, so [k8s-deploy](k8s-deploy.md) AC-4's test, which checked for the oldest post first, now expects the newest first. By the agent, following the approval above.
- 2026-12-25: The repo owner (Sam) asked for a blog that matches the rest of the site and approved [blog-post-pages](blog-post-pages.md), which replaces the look described here. AC-1 and AC-2 are dropped. AC-3, AC-4 and AC-5 still hold. AC-4's test runs at 800 px instead of 1280 px, because the site-wide restyle replaces the Menu button with a top bar on desktop widths.

## Dependencies

- [test-pyramid](test-pyramid.md): its Blog tests (page contents, page buttons, error text, `h5` headlines) must keep passing unchanged.

## Results

No live procedures.
