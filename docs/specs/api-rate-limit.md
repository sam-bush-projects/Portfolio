---
status: implemented
phase: feature
packages: [backend]
---

# Request limit for the blog API

## Problem

`GET /blog` runs a database query for every request and has no limit, so one client can keep the database busy for everyone. CodeQL reports it as `js/missing-rate-limiting` (alert 7, open on `master` since 2026-12-09), and every PR that edits the route gets a red CodeQL check.

## Scope

In:

- a per-visitor request limit on `GET /blog`;
- the `express-rate-limit` package in `backend`.

Out:

- **A limit shared between the two backend pods.** Each pod counts on its own; sharing needs a store such as Redis, which this site doesn't need.
- **A Cloudflare or nginx limit.** It wouldn't cover the route's own code, so the alert would stay open.
- **The `/test` sample routes.** They don't use the database.
- **Caching the posts.** A later spec if load ever matters.

## Behaviour

- Each visitor may call `GET /blog` 100 times a minute per backend pod. The page calls it once per visit, so readers don't reach the limit. With two pods, one visitor gets at most 200 a minute in total.
- Over the limit, the API answers 429 with `{"error":"Too many requests, please try again later."}` and a `Retry-After` header in seconds, without querying the database. The Blog page shows its existing error text with "Request failed with status 429".
- Answers carry the standard `RateLimit` and `RateLimit-Policy` headers (`standardHeaders: "draft-8"`), not the older `X-RateLimit-*` ones.
- **Who counts as one visitor:** the address in `CF-Connecting-IP`, which Cloudflare sets on public traffic and nginx passes on. Without that header, or when it isn't a valid IP address, the connection's own address is used. IPv6 visitors are grouped by /56 network, the package's default. Behind nginx the connection's address is the nginx pod's, so visitors on the home network share one count.
- A client on the home network could send its own `CF-Connecting-IP` and avoid the limit. Public traffic can't, because it only arrives through Cloudflare.
- Counts are kept in memory and start again when a pod restarts. Each `createApp(db)` call has its own counts, so tests don't affect each other.

## Acceptance criteria

- **AC-1:** Given a fake db and one visitor address, when it calls `GET /blog` 101 times within a minute, then the first 100 answer 200 and the 101st answers 429 with the JSON error above and a `Retry-After` between 1 and 60, and the db was queried 100 times. Proof: `backend/test/rate-limit.test.js`
- **AC-2:** Given one `CF-Connecting-IP` is over the limit, when a request arrives with a different `CF-Connecting-IP`, then it answers 200. Proof: `backend/test/rate-limit.test.js`
- **AC-3:** Given requests with no `CF-Connecting-IP`, or with one that isn't an IP address and changes each time, when 101 arrive over one connection address, then the 101st answers 429. Proof: `backend/test/rate-limit.test.js`
- **AC-4:** Given this is merged and CodeQL has finished on `master`, when a human runs `gh api repos/sam-bush-projects/Portfolio/code-scanning/alerts/7 --jq .state`, then it prints `fixed`. If editing the route gave the alert a new number, `gh api "repos/sam-bush-projects/Portfolio/code-scanning/alerts?state=open&ref=refs/heads/master" --jq '.[].rule.id'` doesn't print `js/missing-rate-limiting`. Live procedure, after merge.

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs                    | What ships                                          | Est. core lines |
| --- | ---------------------- | --------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the limiter on the blog API route | 200             |

## Open questions

- How many requests? Default: 100 a minute per visitor and pod.

## Decisions

- 2026-12-25: Fix the CodeQL finding in its own PR, not in PR 231. By the repo owner (Sam, in the blog-restyle thread, on the decision card).
- 2026-12-25: Spec approved at 100 requests a minute per visitor and pod, with a PR. By the repo owner (Sam, in the blog-restyle thread, on the decision card).

## Dependencies

- PR 231 (`blog-editorial-style`): edits the same route, so build this after it merges.
- [public-cutover](public-cutover.md): the Cloudflare Tunnel that sets the visitor's address.

## Results

- 2026-12-25, AC-4: pass. PR 233 merged as 38d058b and CodeQL ran on `master`. Alert 7 prints `fixed`. PR 231's edit to the route had given the finding a new number, alert 11, which was fixed at 20:10 UTC by PR 233's scan. No `js/missing-rate-limiting` alert is open.
- 2026-12-25, live site after the deploy: `https://samuelbush.me/api/blog` answers 200 with `RateLimit` headers. The `pk` value in `RateLimit-Policy` matched the hash of the caller's public address, so visitors are counted by `CF-Connecting-IP` through Cloudflare, Traefik and nginx. The limit itself was not reached on the live site.
