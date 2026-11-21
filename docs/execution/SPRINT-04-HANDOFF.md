# Sprint 04 — Goals and analytics handoff

**Status** — Active. Sprint 03 implementation passed its review.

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
