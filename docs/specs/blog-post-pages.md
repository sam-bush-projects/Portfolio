---
status: implemented
phase: feature
packages: [frontend]
---

# Blog post pages in the portfolio's style

## Problem

The magazine look from [blog-editorial-style](blog-editorial-style.md) makes the blog look like a different site, and the repo owner finds it worse than before. Every post is shown in full in the list, so there is nothing to open and no address to share for one post.

## Scope

In:

- `/blog` in the site's agreed look: plain dark background, dark cards, white and yellow headings, left-aligned text, and the normal font, Menu button and footer;
- a page for each post at `/blog/:id`, opened by clicking its card;
- short previews in the list.

Out:

- **The look of the other pages,** including the top bar, the full-width layout and the heading colour fix. A separate piece of work.
- **New post fields** (dates, images, categories) and titles in the address. A later spec for `backend` and `frontend`.
- **An API route for one post.** The page uses the existing `GET /blog`; there are 11 posts.
- **Post order, page size and the request limit.** Unchanged: newest first, 6 to a page.

## Behaviour

- **List:** "TechBlog" in white and yellow (`#eece1a`), with the greeting below it, on plain near-black (`#18181c`). Everything is left-aligned in a column up to 1200 px wide. Each post is a dark card (`#2b2b30`), three to a row on a desktop. A card shows the title, up to four lines of the text and "Read more". The whole card is clickable and lightens under the pointer. The title is the link, so keyboards and screen readers find one link per card.
- **Post page:** `/blog/<id>` shows an "All posts" link back to `/blog`, the post's title as the page heading, and its full text in a column up to 48 rem wide. An unknown id shows "This blog post doesn't exist." with the same link. Loading and failed requests show a message in the style of the list's.
- **Phones:** one column, and neither page scrolls sideways.
- **Code:** `BlogPost.tsx` is the new page. `useBlogPosts.ts` holds the request that `Blog.tsx` and `BlogPost.tsx` share. `Blog.css` is rewritten and still scopes its page-wide rules (background and full width) with `body:has(#blog)`. The two `@fontsource` packages are removed.
- **Old spec:** in blog-editorial-style, AC-1 and AC-2 (black on white, lead story) are struck through and their tests removed. AC-3 (one column on phones), AC-4 (Home looks the same after leaving the blog) and AC-5 (newest first) stay. AC-4's test expects the dark blog colours before leaving instead of the white ones.

## Acceptance criteria

- **AC-1:** Given the fixture posts and a 1440 px wide window, when `/blog` loads, then the page background is `#18181c`, `#blog` has no background image, the 6 cards are `#2b2b30` in two rows of three, "Tech" is white and "Blog" is `#eece1a`, the headline font and the Menu button's colours are the same as on Home, and no font file is requested. Proof: `playwright/tests/blog-post-pages.spec.ts`
- **AC-2:** Given the fixture posts, when `/blog` loads and the reader clicks the text of Post 2's card, then the address is `/blog/2` and the page heading is "Post 2". Proof: `playwright/tests/blog-post-pages.spec.ts`
- **AC-3:** Given the fixture posts, when `/blog/2` opens directly, then the page shows the heading "Post 2", that post's full text, no other post, and an "All posts" link to `/blog`. Proof: `frontend/src/components/BlogPost.test.tsx`
- **AC-4:** Given the fixture posts, when `/blog/999` opens, then the page shows "This blog post doesn't exist." and the "All posts" link. Proof: `frontend/src/components/BlogPost.test.tsx`
- **AC-5:** Given the request fails with "boom", when `/blog/2` opens, then the page shows "Error loading blog post: boom" and the "All posts" link. Proof: `frontend/src/components/BlogPost.test.tsx`
- **AC-6:** Given a 390 px wide window and a post with long text, when `/blog` and its post page load, then the card shows at most four lines of the text, the post page shows all of it, and neither page scrolls sideways. Proof: `playwright/tests/blog-post-pages.spec.ts`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                          | What ships                                                        | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------- | --------------- |
| 1   | AC-1                         | Walking skeleton: the list in the site's dark look, posts in full | 400             |
| 2   | AC-2, AC-3, AC-4, AC-5, AC-6 | A page per post, with clickable previews in the list              | 350             |

Slice 1 is about half deletions, and also edits blog-editorial-style (two specs in one PR), because its criteria and tests describe the look being removed.

## Open questions

- Which address does a post get? Default: its number, such as `/blog/11`.

## Decisions

- 2026-12-25: Spec and design approved by the repo owner (Sam, in the blog thread, on the decision card), in two PRs.
- 2026-12-25: The approved mockup had the old photo background and centred text. In the interview about the whole site's look, the repo owner chose a plain dark background, left-aligned text and the full page width, so the Behaviour section and AC-1 follow those answers. By the agent, before any code was written.
- 2026-12-25: AC-1's test compares the headline font and the Menu button's colours with Home at 800 px, because the site-wide restyle replaces the button with a top bar on desktop widths. The rest is checked at 1440 px. By the agent.

## Dependencies

- [blog-editorial-style](blog-editorial-style.md): the look this replaces.
- [test-pyramid](test-pyramid.md): its Blog tests must keep passing unchanged.

## Results

No live procedures.
