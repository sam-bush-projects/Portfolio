---
name: add-page
description: Use when an approved spec adds a new route-level page to the React frontend. Adds the component, route, menu item and route test, then runs the check and build.
---

# Add a page

## Read first

- The approved spec in `docs/specs/`.
- `frontend/AGENTS.md` and `AGENTS.md` (in context): Conventions, Subagents.
- `frontend/src/AppRoutes.tsx`: every route.
- `frontend/src/components/Header.tsx`: the navigation menu.
- `frontend/src/AppRoutes.test.tsx`: the route test, which renders every path and expects a heading.
- `frontend/src/theme.ts`: colours and typography.
- An existing page such as `frontend/src/components/About.tsx`.

## Steps

1. Follow the agent order in `AGENTS.md`: the planner maps each `AC-n` to a test first.
2. Add the path to `PATHS` in `frontend/src/AppRoutes.test.tsx`, and write any other `AC-n:` tests the spec needs next to the component (`<Name>.test.tsx`). Run `npm test --workspace frontend` and see them fail.
3. Create `frontend/src/components/<Name>.tsx`: a function component with exactly one `h1` (`Typography variant="h1"` or `component="h1"`). Take colours and fonts from the theme, not hard-coded values.
4. Register the route in `frontend/src/AppRoutes.tsx`.
5. Add a `MenuItem` linking to the path in `frontend/src/components/Header.tsx`, unless the spec says the page is unlisted.
6. If the page fetches data, call `/api/<route>` and stub `fetch` in unit tests; the e2e fixture in `playwright/fixtures.ts` answers API calls in browser tests.
7. Run `npm run check` and `npm run build`. Run `npm run test:e2e` if the spec has an end-to-end criterion.
8. Add the page to the Architecture notes in `frontend/AGENTS.md` if it changes the map.

## Never

- Import from `backend/`; the frontend talks to it only over `/api/*`.
- Hard-code colours or fonts that the theme defines.
- Edit tests to make them pass, or remove a path from the route test.
- Reach a live service from a test.

## Stop and report if

- The spec isn't `approved`.
- The page needs a new API route: run `add-endpoint` first, under its own criteria.
- The page needs a new dependency.

## Report

```
Page: <path> → frontend/src/components/<Name>.tsx
Files changed: <list>
AC tests: <AC — test — pass/fail>
Commands run: npm run check → <result>; npm run build → <result>
Risks: <human-only steps such as a live check on the deployed site, with the exact commands, or "none">
```
