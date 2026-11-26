# Sprint 08 — Communications handoff

**Status** — Accepted. Sprint 09 is next.

| Ticket | Deliverable                       | Review evidence                                                                                                             |
| ------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| AF-081 | Gmail consent and mailbox preview | Verify connection consent, owner-scoped metadata, refresh, revocation and fixture gating.                                   |
| AF-082 | Private email drafts              | Verify authoring, ownership, version conflict handling, deletion, and persistence.                                          |
| AF-083 | Follow-up reminders               | Verify account time zone, state transitions and association with owned communication records.                               |
| AF-084 | Send approval and recovery        | Verify explicit approval bound to a draft version, rejection of stale approval, and replay without duplicate fixture sends. |

Use loopback fixtures for provider verification. The Gmail preview is scoped to thread metadata. Any live Gmail send path requires the account's separate consent and approval of the exact draft. [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) [Gmail synchronization](https://developers.google.com/workspace/gmail/api/guides/sync)

## AF-081 review

The signed-in browser verified the default-disabled state and the opt-in sample workflow from consent through refresh, reload and revocation. All 53 integration and fixture checks passed on fresh PostgreSQL with 29 migrations. The suite verified account isolation, atomic refresh rollback, stale consent, and production fixture gating. The production web build, API and contracts builds, lint, formatting and Prisma validation passed.

GitHub CI used the same PostgreSQL URL as the local default rejected by production authentication. The workspace job now starts and connects to Compose PostgreSQL using a separate CI fixture password. AF-082 email drafts is the next active ticket.

## AF-082 review

The browser verified create, reload, conflict recovery without losing local text, editing, and deletion. All 54 PostgreSQL checks passed with 30 migrations. Scoped lint, Prisma validation, and the production build passed. The corrected Foundation CI run passed on GitHub.

## AF-083 review

The browser verified scheduling and rescheduling in Asia/Kolkata, marking a reminder done, reopening it, and removal when the draft was deleted. All 55 PostgreSQL checks passed with 31 migrations, including concurrent scheduling and draft deletion. Build, lint, formatting, and Prisma validation passed.

## AF-084 review

The signed-in browser verified that simulated delivery is disabled by default, separate consent is required, unsaved edits block approval, and the exact saved draft can be approved and submitted. The receipt survived reload and consent revocation. The failure fixture preserved approval and offered a retry. All 57 PostgreSQL checks passed with 32 migrations, including expiry, stale versions, concurrent send replay, and rollback and recovery. The production web build, API and contracts builds, lint, formatting and Prisma validation passed.

Live Gmail delivery remains disabled. No Google project or real emails were used.
