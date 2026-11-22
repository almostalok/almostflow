# Sprint 08 — Communications handoff

**Status** — Active. The Copilot and Agent sprint passed its review.

| Ticket | Deliverable                       | Review evidence                                                                                                             |
| ------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| AF-081 | Gmail consent and mailbox preview | Verify connection consent, owner-scoped metadata, refresh, revocation and fixture gating.                                   |
| AF-082 | Private email drafts              | Verify authoring, ownership, version conflict handling, deletion, and persistence.                                          |
| AF-083 | Follow-up reminders               | Verify account time zone, state transitions and association with owned communication records.                               |
| AF-084 | Send approval and recovery        | Verify explicit approval bound to a draft version, rejection of stale approval, and replay without duplicate fixture sends. |

Use loopback fixtures for provider verification. The Gmail preview is scoped to thread metadata. Any live Gmail send path requires the account's separate consent and approval of the exact draft. [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) [Gmail synchronization](https://developers.google.com/workspace/gmail/api/guides/sync)
