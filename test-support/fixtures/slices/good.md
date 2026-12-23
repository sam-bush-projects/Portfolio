---
status: approved
phase: harness
packages: [root]
---

# good: a spec sliced within every limit

## Acceptance criteria

- **AC-1:** Given a list, when it is opened, then it shows. Live procedure.
- **AC-2:** Given an item, when it is added, then it shows. Live procedure.
- **AC-3:** Given an item, when it is removed, then it goes. Live procedure.
- **AC-4:** Given no items, when the list opens, then it says so. Live procedure.
- **AC-5:** Given a failure, when the list opens, then it says so. Live procedure.
- **AC-6:** Given two items, when sorted, then they are in order. Live procedure.
- **AC-7:** Given a filter, when set, then matches show. Live procedure.
- ~~**AC-8:** Given a dropped idea, then nothing happens. Live procedure.~~

## Slices

| #   | ACs                          | What ships                       | Est. core lines |
| --- | ---------------------------- | -------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the list page. | 380             |
| 2   | AC-6, AC-7                   | Sorting and filtering.           | 400             |
