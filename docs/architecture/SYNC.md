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

Web task creation and completion first commit an operation to IndexedDB. Entries are keyed by account and replay in insertion order. The browser loads a signed-in account before draining its queue, and each replay carries that expected account to the server. An account mismatch is rejected before the task is written. Successful acknowledgements remove the saved entry. Unavailable requests stay queued, while a rejected operation can be reviewed and explicitly discarded.

A previously signed-in workspace tab can add a task or mark an existing task complete while disconnected. Saved entries survive reloads and stay local when the account changes. A fresh page load needs network access to establish the current account before showing the workspace and replaying queued changes. Task edits, project edits, other resource types, and native offline storage are separate work.
