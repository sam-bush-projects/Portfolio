---
spec: docs/specs/analytics-consent.md
---

# analytics-consent: handoff

This repository is public: no secrets, addresses or account IDs here.

## Plan

Reviewed 2026-12-29 by the main session. Tests go in `describe("analytics-consent")`, unit tier, with `<App />` rendered, `fetch` stubbed and `fireEvent` for clicks. AC-1 to AC-8 are in `frontend/src/components/ConsentBanner.test.tsx`.

### All slices

- The logic is in `frontend/src/analytics.ts`; component files export only components (`react-refresh` lint).
- Read `import.meta.env.VITE_GA_MEASUREMENT_ID` inside a function, never in a module constant, so that `vi.stubEnv` works per test.
- Guard "script added once" by looking for the script in the DOM: StrictMode runs effects twice, and a module flag leaks between tests.
- `gtag` pushes the `arguments` object to `dataLayer`, not an array.
- Tests reset env stubs, `localStorage`, cookies, `dataLayer`, `ga-disable-*`, Google scripts and the URL.

### Slice 1 (AC-1, AC-2, AC-3, AC-4, AC-5)

- New `analytics.ts` (`measurementId()`, `readChoice()`, `saveChoice()`, `loadAnalytics()`) and `components/ConsentBanner.tsx`, rendered in `App.tsx` inside the Router, after the Footer. Styles in `App.css`; map and gotcha in `frontend/AGENTS.md`.
- AC-1 stubs the variable to empty. AC-5 also renders the accepted case in StrictMode and expects one script.
- No criterion covers the look: check it at 390px and 1440px with a test ID, without pressing Accept.

### Slice 2 (AC-6, AC-7, AC-8)

- `analytics.ts`: six-month expiry (one constant, 183 days), storage access inside `try` (the `localStorage` getter itself can throw; writes too), `deleteAnalyticsCookies()`, `withdraw()`. "Cookie settings" in `Footer.tsx`, only with an ID; state shared through `App.tsx`.
- AC-6: set the test page to `https://www.example.com/` with `@vitest-environment-options`, and set a `_ga` cookie with `domain=example.com` too, or a host-only delete passes. Cover page load and Decline. The clean-up also runs without an ID.
- AC-7: order is store `declined`, set `ga-disable`, delete cookies, reload. Decide "was accepted" from the loaded script, not storage. Stub `location` with `vi.stubGlobal`; if that fails, put the reload in a one-function module and mock it.
- Five source files, but one behaviour, so it stays one slice.

### Slice 3 (AC-9, AC-10, AC-11)

- `components/Privacy.tsx` (modelled on `CodeOfConduct.tsx`, scrolls to the top as `BlogPost.tsx` does), the route, links from the banner and the footer, `"/privacy"` in `AppRoutes.test.tsx`, `ENV VITE_GA_MEASUREMENT_ID` in the build stage of `Dockerfile.front`, `harness/analytics-consent.test.js`, and a row in `docs/setup.md`.
- It stays one slice, as approved: the page and the tracking it describes go live together.
- Blocked until Sam gives the measurement ID. AC-10 accepts a placeholder, so compare the value with Sam's.
- `Dockerfile.front` is a sensitive path (/security-review), and this slice changes the live site, so queueing needs Sam's agreement.
- AC-11, after the deploy, in a new Chromium profile with the network log preserved: open the site (banner, no Google request); Accept (`gtag/js`, then `/g/collect`, and `_ga` in `document.cookie`); Cookie settings and Decline (page reloads, no `_ga`); reload (no banner, no Google request).

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-s4akse | #340 |
| 2   | merged    | claude/project-thread-wi3hhp | #341 |
| 3   | in review | claude/project-thread-odsp92 |      |

## Next session

Start line: none; no slice is left to build.

Now: branch claude/project-thread-odsp92, uncommitted none, last `npm run check` pass, next action merge slice 3's PR (it changes the live site), run AC-11 after the deploy, then close the spec: mark this slice merged, record AC-11 under Results, set the spec to `implemented`, move the lessons and delete this file.

Read: the spec and this file. The agreed look of the banner is in the project's shared files, `analytics-consent/`.

Lessons:

- The banner is fixed, so `#root` gets bottom padding while it shows, set in `App.css` from the banner's measured height. The privacy link makes the banner's text longer: measure again at 320, 390, 767, 768 and 1440px that the footer scrolls clear of it.
- `Footer.tsx` hides "Cookie settings" without an ID. The privacy link in the footer has no such condition in the spec.
- Test the withdrawal by stubbing `location` as a whole (`stubReload()` in `ConsentBanner.test.tsx`); jsdom can't reload.
- CodeQL fails a PR on `url.includes("<host>")`, in tests too. Match the start of the URL or its hostname.
