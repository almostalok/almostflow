# Sprint 04 — Goals and analytics handoff

**Status** — Accepted. See the [Sprint 04 review](SPRINT-04-REVIEW.md).

**Objective** — Track owned goals and milestones, share verified contributions from existing records, and rebuild reporting from authoritative data.

## Work order

| Ticket | Deliverable             | Review evidence                                                                                                                                   |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| AF-041 | Goals and milestones    | Verify signed-in management, client-generated IDs, account isolation, version conflicts, and repeat-safe milestone completion.                    |
| AF-042 | Goal links and progress | Verify only owned records contribute, dependency types have enforced constraints, and derived totals match task, project, and milestone outcomes. |
| AF-043 | Analytics               | Verify local daily, weekly, and monthly totals, idempotent rebuilds, and preserved underlying records.                                            |

## Prerequisites and review

Use the accepted account, task, project, and calendar contracts. Confirm each goal target and contribution rule before implementing its affected ticket. Apply the migration on clean PostgreSQL and verify ownership with two accounts. Walk through the normal signed-in web flow and record the commit, environment, tests, and results.

## Specifications

- [Data model](../architecture/DATA_MODEL.md)
- [API](../architecture/API.md)
- [Acceptance](../product/ACCEPTANCE.md)
- [Test plan](../testing/TEST_PLAN.md)

## AF-041 review

The goals page is available from Today. Browser verification covered goal creation, editing, completion and deletion, plus milestone creation, editing, completion and deletion. Thirty-two fresh PostgreSQL integration tests covered two-account isolation, stable ordering, concurrent creation, optimistic versions, exact completion replay, and derived milestone counts. The production build, API and contracts builds, lint and Prisma validation passed.

## AF-042 review

The browser verified direct task and project links, a task reached through both types, and removing each link without modifying the task. Thirty-three fresh PostgreSQL integration tests covered typed ownership, exact and concurrent retries, empty projects, duplicate targets, and progress after source deletion. The production web build, lint, type checking and Prisma validation passed.
