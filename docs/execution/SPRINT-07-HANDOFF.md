# Sprint 07 — Copilot and Agent handoff

**Status** — Active. The Knowledge sprint passed its review.

| Ticket | Deliverable               | Review evidence                                                                                 |
| ------ | ------------------------- | ----------------------------------------------------------------------------------------------- |
| AF-071 | Copilot conversations     | Verify private history, replay handling, provider failures, and accessible signed-in messaging. |
| AF-072 | Typed agent proposals     | Verify schema validation, context boundaries, and separation between proposals and execution.   |
| AF-073 | Permissions and approvals | Verify ownership, policy scope, expiry, and explicit approval before gated execution.           |
| AF-074 | Audit and recovery        | Verify durable outcomes, replay behavior and user-visible execution history.                    |

Use the provider-independent boundary in the [AI architecture](../architecture/AI.md) and the existing authenticated account flow. Use deterministic fixtures for review and keep live provider configuration optional.

## AF-071 review

The signed-in browser verified creating a conversation, sending two messages, and reopening ordered history after reload. The failure fixture preserved the unsent message and allowed a retry. All 48 integration and fixture checks passed on fresh PostgreSQL with 25 migrations. The production web build, API and contracts builds, and lint passed.

The preview uses deterministic local replies. Production conversations can be read and a live provider is required to generate replies. AF-072 typed proposals is the next active ticket.

## AF-072 review

The signed-in browser verified an empty backlog, ordering open tasks by urgency, bounded time allocations, and reopening a saved proposal after reload. The existing daily plan stayed unchanged. All 49 integration and fixture checks passed on fresh PostgreSQL with 26 migrations. The review caught an account deletion failure caused by the item-to-task foreign key. Deferring that check until commit let both account cascades complete while preserving typed ownership. The production web build, API and contracts builds, lint, and Prisma validation passed.

AF-073 proposal approvals is the next active ticket.

## AF-073 review

The signed-in browser verified that approval left the daily plan unchanged, application created an editable draft, and the result persisted after reload. A task changed after approval caused application to stop and left the draft unchanged. All 51 integration and fixture checks passed on fresh PostgreSQL with 27 migrations. The suite verified ownership, expiry, concurrent retries, and atomic rollback under a simulated write failure. The production web build, API and contracts builds, lint, formatting and Prisma validation passed.

AF-074 audit and recovery is the next active ticket.
