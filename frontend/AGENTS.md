# Frontend AGENTS

React 19 single-page app built with Vite 8, MUI 9 and TypeScript 6 (ESM). Root rules apply: [../AGENTS.md](../AGENTS.md).

## Commands

Run inside `frontend/`, or from the root with `--workspace frontend`:

- `npm run dev` starts the Vite dev server on http://localhost:5173, proxying `/api` to the backend.
- `npm run dev:pw` starts the dev server on 127.0.0.1:4173 for the Playwright tests.
- `npm run build` typechecks (`tsc -b`), then builds to `frontend/dist/`.
- `npm run preview` serves the production build.
- `npm run lint` runs ESLint with this package's config (`eslint.config.js`).
- `npm run typecheck` runs `tsc -b`, covering `tsconfig.app.json` (src) and `tsconfig.node.json` (vite config).

- `npm test` runs Vitest (jsdom and React Testing Library) on `src/**/*.test.{ts,tsx}`. The network guard is loaded, and `fetch` is stubbed per test.

## Map

```
index.html            Vite entry HTML
vite.config.ts        React plugin; dev proxy /api -> http://localhost:8080 (prefix stripped)
src/main.tsx          mounts <App /> in StrictMode
src/App.tsx           ThemeProvider + BrowserRouter + Header + routes + Footer + ConsentBanner
src/AppRoutes.tsx     route table: / /about /work /blog /blog/:id /contact /code-of-conduct /privacy
src/analytics.ts      the stored cookie choice, loading Google Analytics and deleting its cookies
src/theme.ts          MUI theme: use it instead of hard-coded colours
src/components/       one function component per page, plus Header and Footer
src/components/useBlogPosts.ts  the blog request, shared by Blog.tsx and BlogPost.tsx
src/components/Blog.css  blog list and post page styles (imported by Blog.tsx and BlogPost.tsx)
src/**/*.test.tsx    unit tests (Vitest), next to the code they test
src/test/            test-only helpers and guard tests
vitest.config.ts     jsdom, src tests only, network-guard setup file
tsconfig.test.json   types for tests (node, JSON fixtures); app tsconfig excludes tests
src/assets/           images imported by components (bundled by Vite)
public/               static files copied as-is (favicon, PDF, manifest, CNAME)
```

## Gotchas

- `useBlogPosts.ts` fetches `import.meta.env.VITE_BLOG_API_ENDPOINT`, defaulting to `/api/blog`. If you change the blog API path, keep that variable working or update both together.
- In development, `/api/*` only works when the backend runs on port 8080 (`node backend/app.js`).
- Blog pagination comes from the `?page=` query parameter, at 6 posts per page. Out-of-range pages are clamped only after the posts load. Clamping earlier turned every deep link into page 1, which was fixed in `test-pyramid`.
- `Blog.css` gives the blog pages the site's dark look on a plain background, with its colours written out on purpose: the plain page and card greys aren't in `theme.ts`. The page-wide background, padding and footer are the shared ones in `App.css`.
- The top bar's links replace the Menu button from 900px, by CSS in `App.css`: the button stays in the DOM. The bar is fixed, `--bar-height` (3.5rem) high, and `#root` is padded to clear it.
- "Resume" (top bar, phone menu, Home) is a plain anchor to a file in `public/files/`, not a route.
- Google Analytics and its consent banner exist only when `VITE_GA_MEASUREMENT_ID` is set at build time. `analytics.ts` reads it inside a function, not in a module constant, so `vi.stubEnv` works in each test. A change to what is measured also updates `Privacy.tsx`.
- Without a valid stored "accepted", `ConsentBanner` deletes the `_ga` cookies, with or without an ID. Declining while the Google script is on the page reloads it; jsdom can't reload, so tests replace `location` as a whole (`stubReload()` in `ConsentBanner.test.tsx`).
- `cookie_domain: "none"` in `analytics.ts` doesn't keep the `_ga` cookies on one host, whatever its comment says: on the live site Google set them for `.samuelbush.me`. Only the stored choice is per host.
- The banner is fixed over the end of the page, so `#root` gets padding while it shows (`App.css`). If its text or buttons grow, check at 320px and 768px that the footer still scrolls clear of it.
- `typescript` is an npm alias for TypeScript 6 (`@typescript/typescript6`).
- Production builds this package inside `Dockerfile.front` (`npm run build --workspace frontend`) and nginx serves only `dist/`, with `nginx/templates/default.conf.template` sending unknown paths to `index.html` and `/api/` to the backend. `tsc -b` typechecks the tests too, so the image build also copies `test-support/` for the shared fixtures. A type error anywhere fails the image build.
- Import images from `src/assets/`: a `"src/assets/..."` string works only on the dev server.

## Specs

- [fast-feedback](../docs/specs/fast-feedback.md): lint and typecheck scripts in the check.
- [project-memory](../docs/specs/project-memory.md): this file.
- [test-pyramid](../docs/specs/test-pyramid.md): Vitest unit tests (Blog, routes) and the network guard.
- [frontend-image](../docs/specs/frontend-image.md): the production image builds and serves `dist/`.
- [work-projects](../docs/specs/work-projects.md): the Work page cards and their imported covers.
- [blog-editorial-style](../docs/specs/blog-editorial-style.md): the Blog page's earlier magazine look; its phone, leaving-the-page and order criteria still hold.
- [blog-post-pages](../docs/specs/blog-post-pages.md): the Blog page's dark look and cards, and a page per post.
- [desktop-look](../docs/specs/desktop-look.md): the shared full-width dark look, the top bar, the buttons on Home and Contact, Work's featured projects and grid, About's jobs, Education and photo, and the resume download.
- [projects-in-progress](../docs/specs/projects-in-progress.md): the Work page's "In progress" section and the "More projects" heading.
- [about-bio](../docs/specs/about-bio.md): the bio on About and the line under its title.
- [work-image-links](../docs/specs/work-image-links.md): each cover on the Work page links to its project.
- [analytics-consent](../docs/specs/analytics-consent.md): the consent banner, the privacy page and Google Analytics, loaded only after Accept.
