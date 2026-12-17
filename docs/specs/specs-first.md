---
status: implemented
phase: harness
packages: [root]
---

# Specs first: workflow, template and index

## Problem

Agents work best from spec to tests to code, with each acceptance criterion becoming a named test. `docs/specs/` exists but has:

- no workflow;
- no template;
- no rules for acceptance criteria;
- no index;
- no check that a criterion's test exists.

## Scope

In:

- `docs/specs/README.md`;
- `docs/specs/_template.md`;
- the index table;
- harness tests for frontmatter, the index and AC → test links;
- recording AC-11 of `fast-feedback` and marking that spec `implemented`.

Out:

- the `write-spec` skill, which drafts specs from the template: Layer 6;
- the planner and reviewer agents' AC → test maps: Layer 5.

## Behaviour

`docs/specs/README.md` contains:

- **Workflow:**
  1. copy `_template.md`;
  2. draft it;
  3. a human approves it, and the status becomes `approved`, with the decision dated;
  4. write failing `AC-n:` tests;
  5. implement;
  6. mark it `implemented` and record live-procedure results.

  **Only `approved` specs are implemented.**

- **Acceptance-criteria rules:**
  - criteria are numbered `AC-1`, `AC-2`, … and never renumbered (a dropped criterion is struck through, not reused);
  - each is written as Given / When / Then with an observable value;
  - failure paths are covered;
  - each criterion ends with either `Proof: <test file>` or `Live procedure`.
- **Test naming:** `describe("<spec-slug>")` with `it("AC-n: …")`, so `grep "AC-3:"` finds the proof.
- **Live procedures:** a criterion only a human or a live system can check gives the exact steps and expected output. The results go in the spec's Results section. Until they're in, the index shows "approved (AC-n pending after merge)".
- **Status table:** `draft`, `approved`, `implemented`, `superseded`.
- **Index:** one row per spec, with columns Spec, Phase, Packages and Status.

`docs/specs/_template.md` has:

- frontmatter: `status`, `phase`, `packages`;
- sections: Problem, Scope (In, and Out with where each item goes instead), Behaviour, Acceptance criteria, Open questions (each with a default), Decisions (dated), Dependencies, Results.

## Acceptance criteria

- **AC-1:** Given every `docs/specs/*.md` except `README.md` and `_template.md`, when the harness test runs, then:
  - each has frontmatter with `status` set to one of `draft`, `approved`, `implemented` or `superseded`;
  - a non-empty `phase`;
  - a non-empty `packages` list.

  A missing or unknown value fails the test and names the file. Proof: `harness/specs.test.js`.

- **AC-2:** Given the README index, when the harness test runs, then every spec file has exactly one row whose status agrees with its frontmatter. "approved (AC-n pending after merge)" counts as `approved`. A spec missing from the index, or an index row with no file, fails the test. Proof: `harness/specs.test.js`.
- **AC-3:** Given a spec, when its Acceptance criteria section is read, then:
  - its IDs are `AC-1` to `AC-n` with no duplicates;
  - each criterion has `Proof: <path>` or `Live procedure`.

  Proof: `harness/specs.test.js`.

- **AC-4:** Given a spec whose status is `approved` or `implemented`, when a criterion names `Proof: <path>`, then that file exists and contains the text `AC-n:` for that criterion. Proof: `harness/specs.test.js`.
- **AC-5:** Given `_template.md`, when the harness test runs, then it has the frontmatter keys and every section listed under Behaviour, and its own placeholder criteria pass AC-3. Proof: `harness/specs.test.js`.
- **AC-6:** Given `fast-feedback.md`, when this PR merges, then:
  - its AC-11 result is recorded, from #157's `check` job, which went green at 2026-12-09T04:20:19Z;
  - its status is `implemented`.

  Proof: `harness/specs.test.js` (via AC-1 and AC-2).

## Open questions

- None open.

## Decisions

- 2026-12-09: Layers 1 and 2 ship in one PR, with one spec each.
- 2026-12-09: Spec approved.
- 2026-12-09: AC-4 (proof files contain `AC-n:`) applies only to `approved` and `implemented` specs, not drafts.
- 2026-12-17: AC-4 skips criteria that a spec's index row marks pending ("approved (AC-6 to AC-10 pending, slice 2)"), so a spec built in slices can ship slice 1 first (Sam, in [pre-push-review](pre-push-review.md)). The `vertical-slices` port may replace this with a slice-aware check.

## Dependencies

- `fast-feedback` (implemented).
- `project-memory`: `AGENTS.md`'s Definition of done points here.
