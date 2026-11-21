# Sprint 02 — Core execution handoff

**Status** — Accepted. See the [Sprint 02 review](SPRINT-02-REVIEW.md). AF-021 passed clean PostgreSQL integration tests and a browser walkthrough. AF-022 daily habits passed fresh PostgreSQL and browser checks. AF-023 focus sessions passed browser reload and PostgreSQL concurrency checks. AF-024 night-before plans passed ordering, save, reload, and approval checks. AF-025 now has a web task queue for offline creation and completion. A browser test covered reload, account isolation, reconnect, and explicit discard on conflict. Desktop and mobile now have signed-in task and project views, task creation, and task completion. Android and iOS bundles and the mocked desktop interaction test passed. The online desktop revision passed both hosted native builds. Native offline work is under review.

## Work order

| Ticket | Deliverable                                  | Review evidence                                                                                              |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| AF-021 | Tasks and projects schema, ownership and API | Owner-scoped CRUD, same-owner project assignment, version conflict, idempotent completion                    |
| AF-022 | Habits and daily check-ins                   | One occurrence per scheduled local date, duplicate submission is safe, history respects the chosen time zone |
| AF-023 | Focus sessions                               | Start, stop, resume after reload, correct duration and safe retries                                          |
| AF-024 | Night-before plans                           | Save and reopen a draft, order items, explicitly approve, reject invalid state changes                       |
| AF-025 | Client surfaces and offline mutations        | Account-scoped queues, recovery after restart, conflict messaging and consistent replay across clients       |

## First handoff

Start with tasks and projects. Use the authenticated account from the Sprint 01 session. Store ownership in the database and validate project transfers on the server. A completed task remains independent of calendar time blocks. Use feature-level request validation and one typed response contract for clients. Test using two fixture accounts and verify migration on clean PostgreSQL before integrating product screens.

## Keep for review

Confirm task statuses and transitions, ordering, how unfinished subtasks affect completion, local dates for check-ins and plans, and what the client can do while offline. The site and device-specific navigation should follow the approved design baseline and use distinct labels for workspace views, quick actions, and notification settings.

References: [Data model](../architecture/DATA_MODEL.md), [API](../architecture/API.md), [offline sync](../architecture/SYNC.md), [product acceptance](../product/ACCEPTANCE.md).

## AF-025 review update

The task change feed now supports incremental pulls, deletion tombstones, and account-bound cursors. Fresh PostgreSQL integration tests covered paging, account isolation, mutation replay, and concurrent commits. A separate migration check verified that existing tasks are available after upgrade. A browser walkthrough confirmed that the open web workspace receives a task created and deleted by a second signed-in session without reloading. The walkthrough also covered an IndexedDB operation remaining blocked after reload until explicit discard. The API and web type checks, the two foundation smoke tests, and the 25 PostgreSQL integration tests passed.

## Native implementation review

Mobile stores encrypted task and project previews and offline changes. Mobile model tests, lint, type checking, and Android and iOS exports passed. Desktop saves an encrypted task queue; lint, type checking, the frontend build, and a mocked WebView walkthrough passed. The desktop walkthrough covered restart, account isolation, retry, and explicit discard. Hosted native builds and Rust persistence tests passed for the offline desktop revision. Native device launch and live Google verification remain scheduled for Sprint 09.
