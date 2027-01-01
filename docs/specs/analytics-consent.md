---
status: implemented
phase: feature
packages: [root, frontend]
evidence-date: 2026-12-29
---

# Site analytics with a consent banner

## Problem

Sam wants to know how the portfolio is used, and wants visitors to be asked first: without consent, no analytics cookies stay in the browser. Today the only measurement is Cloudflare Web Analytics, which is switched on for the domain in Cloudflare and adds its script at the edge. It counts page views without cookies, but can't record events such as a resume download. The site has no consent banner and no privacy page.

## Scope

In:

- Google Analytics 4, loaded only after a visitor accepts;
- a consent banner with Accept and Decline, a "Cookie settings" button in the footer, and deletion of the analytics cookies whenever there is no consent;
- a privacy page at `/privacy`, which Google's terms require.

Out:

- **Cloudflare Web Analytics.** Stays as it is. It is a setting in Cloudflare, not code here.
- **The `cf_clearance` cookie.** Cloudflare's bot protection sets it as `HttpOnly`, so no script on the page can read or delete it. The privacy page names it.
- **Ads features.** Google signals and ad personalization are switched off.
- **Custom events.** GA4's enhanced measurement already records route changes, PDF downloads and outbound clicks. Others need their own spec.
- **A blog post about this.** The thread that writes the blog posts, once this is live.

## Behaviour

**Measurement ID.** The frontend reads `VITE_GA_MEASUREMENT_ID` at build time. Only `Dockerfile.front` sets it, in slice 3. Without it (development, tests, and production until slice 3) there is no banner, no "Cookie settings" button and no Google request. The ID is public: it is in the page of every site that uses GA4.

**Before a choice.** The banner is a region named "Cookie choice", fixed to the bottom of the window. It doesn't block the page. Its text is: "Can I use Google Analytics cookies to see which pages people read? It only loads if you accept." Accept and Decline have the same size and style. No request goes to Google (Google calls this basic consent mode).

**Accept.** Stores the choice and adds `https://www.googletagmanager.com/gtag/js?id=<ID>` once. The `config` call has `cookie_domain: "none"`, `allow_google_signals: false` and `allow_ad_personalization_signals: false`. With `cookie_domain: "none"` the cookies belong to the exact host, because `samuelbush.me` and `www.samuelbush.me` both serve the site and each keeps its own choice. (In production Google sets them for the whole domain instead; only the choice is per host. See Results.)

**Decline.** Stores the choice, deletes the analytics cookies and loads nothing.

**The stored choice** is `{"choice":"accepted"|"declined","at":<ms>}` in `localStorage` under `analytics-consent`. It lasts six months, then the banner asks again. A missing, expired or unreadable value, or blocked storage, counts as no choice.

**Deleting cookies.** On every page load without a valid "accepted", the site expires `_ga` and every cookie that starts with `_ga_`, on the host and its parent domains. Other cookies are untouched.

**Changing it later.** "Cookie settings" in the footer opens the banner again. Declining after accepting sets `window["ga-disable-<ID>"] = true`, deletes the cookies and reloads the page, so that the running Google script can't write them again.

**`/privacy`** says that the site uses Google Analytics only with consent, what it records, the cookies `_ga` and `_ga_<ID>` (two years), Cloudflare's cookieless page counts, `cf_clearance`, and how to change the choice. It links to Google's "How Google uses information from sites or apps that use our services". The banner and the footer link to it.

## Acceptance criteria

- **AC-1:** Given no `VITE_GA_MEASUREMENT_ID`, when the app renders, then there is no "Cookie choice" region and no script from `googletagmanager.com`. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-2:** Given an ID and no stored choice, when the app renders, then the "Cookie choice" region has Accept and Decline buttons and there is no script from `googletagmanager.com`. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-3:** Given the banner, when the visitor accepts, then the banner goes away, `analytics-consent` holds `accepted`, and exactly one `gtag/js?id=<ID>` script is added, with the three `config` settings above. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-4:** Given the banner, when the visitor declines, then the banner goes away, `analytics-consent` holds `declined` and no Google script is added. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-5:** Given a stored choice less than six months old, when the app renders, then there is no banner, and the Google script is added for `accepted` and not for `declined`. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-6:** Given cookies `_ga`, `_ga_ABC123` and `theme`, when the app renders without a valid `accepted`, or the visitor declines, then only `theme` is left; with a valid `accepted` all three stay. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-7:** Given a visitor who accepted, when they press "Cookie settings" in the footer and then Decline, then `window["ga-disable-<ID>"]` is `true`, the `_ga` cookies are gone, `declined` is stored and the page reloads. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-8:** Given a choice older than six months, a value that isn't valid JSON, or a `localStorage` that throws, when the app renders, then the page renders, the banner shows and no Google script is added. Proof: `frontend/src/components/ConsentBanner.test.tsx`
- **AC-9:** Given `/privacy`, when it renders, then it names Google Analytics, `_ga`, Cloudflare and `cf_clearance`, and the banner and the footer link to it. Proof: `frontend/src/components/Privacy.test.tsx`
- **AC-10:** Given `Dockerfile.front`, when the harness test reads its build stage, then `VITE_GA_MEASUREMENT_ID` is set to a value that matches `G-[A-Z0-9]+` before the frontend build runs. Proof: `harness/analytics-consent.test.js`
- **AC-11:** Given the deployed site and a new Chromium profile, when `https://samuelbush.me/` opens, then no request goes to `googletagmanager.com` or `google-analytics.com`; after Accept, a `/g/collect` request is sent and `_ga` exists; after Cookie settings and Decline, no `_ga` cookie is left and a reload sends nothing to Google. Live procedure, after merge.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                          | What ships                                                                         | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the banner, the stored choice and loading Google Analytics       | 330             |
| 2   | AC-6, AC-7, AC-8             | Deleting cookies, "Cookie settings" in the footer, and asking again after 6 months | 220             |
| 3   | AC-9, AC-10, AC-11           | The privacy page and the measurement ID, which switches it on for visitors         | 220             |

Slices 1 and 2 change nothing that visitors see, because production has no ID until slice 3.

## Open questions

- **Which analytics tool?** Default: A.

  | Option                                                   | Basis              | Evidence                                                                                                                                                                                                                             | Source                                                                                                       |
  | -------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
  | **A. Google Analytics 4, with the banner (recommended)** | practice, judgment | It matches the request: it sets cookies that need consent, and the banner controls them. It records route changes and PDF downloads. Visitors who decline aren't counted in it. It needs a free Google Analytics account.            | https://support.google.com/analytics/answer/11397207 and https://support.google.com/analytics/answer/9216061 |
  | B. Only Cloudflare Web Analytics, already on; no banner  | practice, judgment | Nothing to build. It has no custom events, so no resume downloads, and keeps six months of data. A check of the live site on 2026-12-29 found its script running and no analytics cookies, so a banner would have nothing to delete. | https://developers.cloudflare.com/web-analytics/faq/                                                         |
  | C. Umami on the home cluster, no banner                  | practice, judgment | The data stays on Sam's own servers. It adds a service to run, with a PostgreSQL database that must keep its data; the site's Postgres reseeds on every start.                                                                       | https://docs.umami.is/docs/install                                                                           |

- **How long does a choice last?** Default: A.

  | Option                          | Basis    | Evidence                                                                                                        | Source                                                                                                                                                                                       |
  | ------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | **A. Six months (recommended)** | practice | The UK regulator suggests asking again every six months, and not sooner after a refusal. The law sets no limit. | https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/how-do-we-manage-consent-in-practice/ |
  | B. Until the visitor changes it | judgment | Fewer questions, but an old choice is never checked again.                                                      |                                                                                                                                                                                              |

## Decisions

- 2026-12-29: Spec approved with Google Analytics 4 and a choice that lasts six months, by the repo owner (Sam, in the project thread).

## Dependencies

- Human step for slice 3: create a GA4 property for `https://samuelbush.me` with enhanced measurement on, set data retention to 14 months, and give the measurement ID (`G-…`). Slice 3 adds the row to [setup.md](../setup.md).
- Google's terms require the privacy page: https://marketingplatform.google.com/about/analytics/terms/us/
- [frontend-image](frontend-image.md): the image build that gets the ID.

## Results

- 2027-01-01 (UTC), AC-11, cloud session: pass. Playwright's Chromium with a new profile opened `https://samuelbush.me/` after the deploy of #356.
  - First visit: the banner showed, and no request went to Google.
  - Accept: `gtag/js` answered 200, `/g/collect` answered 204, and `_ga` and `_ga_<ID>` existed. Chromium cut their two years to 400 days.
  - Cookie settings and Decline: the page reloaded and no `_ga` cookie was left. Another reload sent nothing to Google and showed no banner.
- 2027-01-01 (UTC), the cookies' domain, same session: it differs from Behaviour. With `cookie_domain: "none"` Google set the cookies for `.samuelbush.me`, not for the exact host, so `www.samuelbush.me` should see them too (not tested: that host was blocked in the session). The code deletes them on the parent domain as well, so a visit to `www` without an accepted choice would delete them. Left as it is: no analytics cookie stays without consent on the host being visited, and the cost is that such a visitor counts as new.
- The web stream in Google Analytics is for `https://www.samuelbush.me`. AC-11 shows that visits to `samuelbush.me` are sent to it.
