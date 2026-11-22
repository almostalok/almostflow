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
