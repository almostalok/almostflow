# Sprint 06 — Knowledge handoff

**Status** — Accepted. Sprint 07 is active.

**Objective** — Make private notes easy to write, organize, retrieve, and restore while preserving edit history.

## Work order

| Ticket | Deliverable               | Review evidence                                                                                                     |
| ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| AF-061 | Notes and version history | Verify private note CRUD, explicit stale-edit conflicts, ordered history, and restoring an earlier revision.        |
| AF-062 | Collections               | Verify owned collections, typed note membership, safe link retries, and independent note retention.                 |
| AF-063 | Attachments               | Verify upload type and size validation, owned downloads, metadata and object consistency, and removal.              |
| AF-064 | Search                    | Verify account-scoped matching, titles and body search, relevant ordering, and removal from results after deletion. |

## Prerequisites and review

Use the signed-in workspace and existing ownership, versioning, and synchronization contracts. Verify storage and migrations in an isolated test environment. Use a fixture object store for review. Record browser evidence for each finished workflow. Run tests with two accounts and verify stale edits explicitly.

## Specifications

- [Data model](../architecture/DATA_MODEL.md)
- [API](../architecture/API.md)
- [Offline synchronization](../architecture/SYNC.md)
- [Security](../security/THREAT_MODEL.md)

## AF-061 review

The browser verified creating and editing a note, retaining the unsaved draft when a concurrent save made its version stale, explicitly loading the current note, restoring an earlier revision, and deleting the note. All 42 integration and fixture checks passed on fresh PostgreSQL with 21 migrations. An additional targeted run verified the final text and revision-source validation. The production build, API and contracts builds, lint and formatting passed.

## AF-062 review

The signed-in browser verified creating and renaming a collection, linking and unlinking notes, and opening the linked note directly. Deleting the collection preserved the note and its revision history. All 43 integration and fixture checks passed on fresh PostgreSQL with 22 migrations. The production web build, API and contracts builds, lint, and formatting passed.

AF-063 attachments is the next active ticket.

## AF-063 review

The signed-in browser verified file type rejection, upload, reload, download with the original bytes and filename, and removal. All 45 integration and fixture checks passed on fresh PostgreSQL with 23 migrations. They covered upload retries, two-account isolation, rollback on storage failure, the per-note cap, and cleanup after note deletion. The production web build, API and contracts builds, and lint passed.

Production attachment storage needs a deployed object store. The private PostgreSQL fixture is limited to loopback development and tests.

## AF-064 review

The signed-in browser verified invalid input, a query with no matches, title-first ordering, opening the matching note, and removal of deleted notes from results. All 46 integration and fixture checks passed on fresh PostgreSQL with 24 migrations. The production web build, API and contracts builds, and lint passed.
