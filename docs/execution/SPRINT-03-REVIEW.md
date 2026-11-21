# Sprint 03 — Today and calendar review

**Status** — Implementation accepted at $reviewed. Live provider acceptance remains pending Google Cloud configuration.

- AF-031 added the signed-in Today workspace with the account-local date, saved plan, and due tasks. Browser sign-in, empty and populated states, retry, and date-preserving navigation passed.
- AF-032 added owned time blocks and optional task links. The calendar walkthrough covered creation, overnight overlap, moving and deleting. The linked task retained its completion state and version.
- AF-033 added daily and weekly recurrence, stable occurrence dates, individual overrides and cancellation. Browser and deterministic tests covered changing one occurrence and historical offset transitions.
- AF-034 added separate read-only Google Calendar consent and a web import preview. Fixture tests covered denied consent, per-account state, encrypted credentials, pagination, cursor reset, a transient partial pull, revoked access, and disconnect fencing an in-flight import. A mocked browser walkthrough covered disabled controls, consent redirect, sync, preview, and confirmed disconnect.

All 31 integration tests passed against fresh PostgreSQL, plus seven recurrence tests, five provider adapter tests, three web local-time tests, web production build, type checks and lint.

Google Cloud configuration and live consent, sync and revocation are pending. The integration displays imported records in a separate preview. Expansion of provider recurrence into the internal day view remains separate.
