---
status: approved
phase: harness
packages: [root]
evidence-date: 2026-12-26
---

# good: a spec whose open questions pass the evidence check

## Open questions

- **Maximum age?** Default: A.

  | Option                             | Basis           | Evidence                  | Source                                      |
  | ---------------------------------- | --------------- | ------------------------- | ------------------------------------------- |
  | **A. Twelve months (recommended)** | trend, judgment | Spans two radar editions. | https://example.com/2020-01/radar (2025-12) |
  | B. Six months                      | judgment        | Fresher.                  |                                             |

- **Cap value?** Default: A.

  | Option                        | Basis    | Evidence             | Source                          |
  | ----------------------------- | -------- | -------------------- | ------------------------------- |
  | **A. Measured (recommended)** | data     | Counted in the repo. | `grep a AGENTS.md \| wc -l`     |
  | B. Vendor default             | practice | The vendor's guide.  | https://example.com/docs/limits |

## Decisions

- None.
