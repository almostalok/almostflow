# Offline synchronization

## 11. Offline storage

| Platform | Local persistence                       |
| -------- | --------------------------------------- |
| Web      | IndexedDB                               |
| Desktop  | SQLite through a controlled Tauri layer |
| Mobile   | SQLite through Expo-compatible storage  |

Sensitive local records require platform-appropriate protection. Encryption, secure key storage and logout behavior must be specified for each platform.

Not every external action can run offline. Internal task, note, habit and health-log changes can be queued; sending email or modifying provider-owned records may require an active connection.

## 12. Synchronization protocol

1. Client creates a mutation with an operation ID and base record version.
2. Mutation is written to local storage and an outbox transactionally.
3. Sync worker submits pending operations in dependency order.
4. Server authenticates, authorizes and validates each operation.
5. Server applies accepted changes and records a durable change event.
6. Client receives acknowledgements and updates local versions.
7. Other devices pull changes using their server-issued cursor.
8. Conflicts follow domain-specific resolution rules.

### Conflict strategy

| Entity          | Strategy                                                 |
| --------------- | -------------------------------------------------------- |
| Task completion | Idempotent state transition                              |
| Task metadata   | Version check; merge independent fields where safe       |
| Water logs      | Append-only entries with unique operation IDs            |
| Workout sets    | Stable set IDs and ordered sequence                      |
| Notes           | Version history and explicit conflict resolution         |
| Daily plans     | Server versioning and approval-state checks              |
| Calendar events | Provider-aware reconciliation                            |
| AI actions      | Exactly-once intent with idempotent execution safeguards |

We should not use unconditional last-write-wins for all entities.

## 13. Sync reliability requirements

- Cursor-based incremental synchronization.
- Idempotent mutation processing.
- Tombstones for deleted records.
- Retry with exponential backoff and jitter.
- Conflict detection using record versions.
- Server-side change retention and cursor expiry policies.
- Full resynchronization when incremental history is unavailable.
- Observable sync diagnostics.
- Explicit handling of clock skew.
- Recovery after application crashes.

Pending details include the wire format, cursor lifetime, retention and full-resync behavior, local migration policy and exact conflict rules.

## AF-025 web task queue

Web task creation and completion first commit an operation to IndexedDB. Entries are keyed by account and replay in insertion order. The browser loads a signed-in account before draining its queue, and each replay carries that expected account to the server. An account mismatch is rejected before the task is written. Successful acknowledgements remove the saved entry. Unavailable requests stay queued. A rejected queue head is saved as blocked and remains available for explicit discard after reload. A changed account is treated as a session mismatch, so replay can resume when the original account returns.

A previously signed-in workspace tab can add a task or mark an existing task complete while disconnected. Saved entries survive reloads and stay local when the account changes. A fresh page load needs network access to establish the current account before showing the workspace and replaying queued changes. Task edits, project edits, other resource types, and native offline storage are separate work.

## AF-025 task change feed

Authenticated clients pull `GET /v1/sync/tasks`. Omit `cursor` for the first page and pass the returned cursor to continue. The endpoint defaults to 50 changes per page and accepts up to 100. A cursor belongs to one account. Each change carries a task ID, version, and task snapshot. A null snapshot represents a deletion.

PostgreSQL records each change in the same transaction as the task write. Per-account cursor allocation follows commit visibility so a client cannot skip a task change published by a concurrent writer. The migration seeds the feed with existing tasks.

The web task workspace holds its cursor and downloaded tasks in memory. It pulls after confirmed writes, on reconnect, when the tab becomes visible, and every 15 seconds while visible and online. Reloading starts a fresh pull. Feed retention, cursor expiration, and persistent client snapshots remain open.

## AF-025 mobile task queue

The mobile workspace stores a bounded task and project cache and FIFO task outbox in Expo SQLite. An AES-256-GCM key in SecureStore protects each account and API origin. A previously signed-in account can reopen cached data if the API is unavailable. Creation and completion update the local workspace before replay, with retry on workspace open, manual sync, and while the app is foregrounded. A rejected operation remains blocked until discard. Discarding a rejected create also removes any dependent completion.

Existing mobile sessions created before the API origin was attached to credentials require one sign-in. Successful logout clears the local session. Its encrypted outbox remains available when the same account signs in again.

## AF-025 desktop task queue

The Tauri app saves task creation and completion to SQLite before replay. AES-256-GCM protects payloads. The desktop key is stored in Windows Credential Manager or macOS Keychain and scoped to the API origin. Native commands verify the active account before opening its queue. Pending changes replay in order after reconnect or manual refresh. A permanent rejection stays blocked until the user discards it.

Desktop stores pending changes across restart. An online session restore is needed after a cold start to establish the account. Existing tasks can be completed offline while the signed-in workspace still has them loaded. New tasks can be completed once the server has accepted their creation.
