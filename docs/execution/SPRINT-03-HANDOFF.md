# Sprint 03 — Today and calendar handoff

**Status** — Implementation accepted. See the [Sprint 03 review](SPRINT-03-REVIEW.md). The Google Cloud project stays unconfigured.

**Objective** — Give a signed-in account a daily view of their tasks and calendar, with internal time blocks and timezone-aware recurrence. Moving a block must preserve the linked task's status.

**Prerequisites** — Accepted Sprint 02 review, task and plan API contracts, account timezone preference, and the existing design baseline.

## Work order

| Ticket | Deliverable                       | Review evidence                                                                                                                                                                            |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AF-031 | Today view                        | Verify local day boundaries, task and plan sections, empty and error states, and accessible navigation.                                                                                    |
| AF-032 | Calendar and internal time blocks | Verify owned CRUD, required start and end, safe retries, local-day queries, and task state remaining stable when linked blocks move or are deleted.                                        |
| AF-033 | Recurrence                        | Verify supported rules and occurrence identity, DST transitions, timezone changes, and instance edits or cancellations.                                                                    |
| AF-034 | Google Calendar adapter           | Verify consent, cursor recovery, retries, disconnect and revoked grants using a fixture provider. Keep live connection disabled until a Google Cloud project is authorized and configured. |

## Review gate

Define the response contracts and recurrence semantics before implementing their affected tickets. Run timezone fixtures across midnight, DST gaps, and DST overlaps. Exercise task and calendar operations from the signed-in UI and validate ownership with two accounts. Record the commit, environments, commands, and results for each signed-off ticket. Record the deferred live provider check separately.

## Specifications

- [Data model](../architecture/DATA_MODEL.md)
- [API](../architecture/API.md)
- [Integrations](../architecture/INTEGRATIONS.md)
- [Product acceptance](../product/ACCEPTANCE.md)

## AF-031 review

The signed-in browser walkthrough passed the empty workspace, populated plan and due list, recoverable failure, retry, and same-day plan navigation. The production web build and 27 PostgreSQL tests passed, including short and long local days, task boundaries, ordering, deleted items, and account isolation.

## AF-032 review

The internal calendar passed 29 fresh PostgreSQL integration tests and a production web build. Tests covered same-account task links, concurrent create replay, optimistic version checks, delete replay, exact local day boundaries, repeated and skipped midnight, and a skipped local date. The browser walkthrough covered creating an overnight block, moving it without changing its linked task, switching dates, and confirming deletion. Three browser-side local time tests passed.

## AF-033 review

Daily and weekly series retain their creation time zone and original occurrence dates. The browser walkthrough verified a bounded series, a single-occurrence edit and cancellation, preserved sibling dates, and series deletion. Thirty PostgreSQL integration tests, seven recurrence and date-window tests, three web local-time tests, and the production build passed. Today and calendar now calculate civil dates in the same server runtime as recurrence. The PostgreSQL suite includes a historical rollback that resumes on the prior civil date before midnight repeats.
