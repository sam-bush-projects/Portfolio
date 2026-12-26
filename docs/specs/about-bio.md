---
status: implemented
phase: feature
packages: [frontend]
evidence-date: 2026-12-26
---

# A current bio on the About page

## Problem

The bio on `/about` predates Sam's current work. It calls Sam a "proud graduate", lists jQuery and AngularJS as skills, and doesn't mention SecurityMetrics, infrastructure or any current project. The line under the page title ("Team player, quick learner, and avid traveler....") says nothing about what Sam does.

## Scope

In:

- the bio text on `/about`;
- the line under the "About me" title.

Out:

- **Job history, education and the photo.** Set by [desktop-look](desktop-look.md); unchanged.
- **The Home page line.** It already gives the current job and degree.
- **The Work page and the blog.** Other work covers them.

## Behaviour

The line under the title reads:

> I automate infrastructure and build software.

The bio has three paragraphs, with a gap between them:

> I'm a senior IT engineer at SecurityMetrics, where I build applications, APIs and CI/CD pipelines that automate IT work, and manage network security as code. Before that, I was a site reliability engineer at Utah Valley University, where I also earned my master's in computer science.
>
> Outside work, I run my own Kubernetes cluster, which hosts this site. My current projects are Job Alerts, which emails you when a company posts a job that matches your keywords, and AI Bootstrap, a template that lets AI agents plan, build and test code while a human decides what merges.
>
> I started coding as a teenager and turned the hobby into a career after a deployment with the Army.

Work facts match the job entries on the same page, project facts match the cards on `/work`, and the last paragraph is kept from the old bio.

## Acceptance criteria

- **AC-1:** Given the About page, when it renders, then the line under the title and the three bio paragraphs read exactly as in Behaviour. Proof: `frontend/src/components/About.test.tsx`
- **AC-2:** Given the About page, when it renders, then "proud graduate", "jQuery", "AngularJS" and "avid traveler" appear nowhere on it. Proof: `frontend/src/components/About.test.tsx`

## Slices

One slice is one PR, and every criterion is in exactly one slice. See Slice rules in [README.md](README.md).

| #   | ACs        | What ships                                             | Est. core lines |
| --- | ---------- | ------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2 | Walking skeleton: the new bio and line under the title | 60              |

## Open questions

None open.

## Decisions

- 2026-12-26: Spec and bio wording approved by the repo owner (Sam, in the project thread), with one change: the bio names only the site reliability engineer job at Utah Valley University.

## Dependencies

None.

## Results

- 2026-12-26, paragraph gap, cloud session (production build served by `vite preview`, Chromium at 1440 and 390 px wide): the three paragraphs show with a gap between them.
