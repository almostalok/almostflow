# Implementation tickets

## AF-000 Repository foundation

**Status** — Accepted. Hosted workspace, live services and both native desktop builds passed. See the [Sprint 00 review](SPRINT-00-REVIEW.md).

**Prerequisites** — Git, compatible Node and pnpm, Docker with Compose, a supported Tauri toolchain (Windows C++ build tools and WebView2 on Windows), and platform test tooling for Expo. Check the versions against official framework requirements when scaffolding.

**Local preflight** — Git 2.56.0, Node 24.22.1, npm 11.19.1, Rust and Cargo 1.100.0 were available. pnpm 10.34.9 runs through Corepack. Docker and adb were unavailable on PATH. The Windows native toolchain, emulators and CI remain unverified.

**Specification references** — [System](../architecture/SYSTEM.md), [test plan](../testing/TEST_PLAN.md), [roadmap](ROADMAP.md).

**Scope** — Initialize Git and the pnpm/Turborepo workspace. Scaffold Next.js, Tauri/React, Expo, NestJS and worker apps and the shared packages. Configure reproducible dependency installs, TypeScript, linting, formatting, CI and local commands. Start PostgreSQL and Redis locally through Compose. Validate all applicable framework entry points.

**Data and behavior** — PostgreSQL and Redis local health checks only. No product migrations or business APIs. App shells and service startup are sufficient for this ticket.

**Acceptance** — A clean checkout installs from a committed lockfile, workspace checks and applicable builds pass, the web and API entry points respond, the worker starts and stops with Redis, Windows and macOS native builds and Android and iOS bundle exports succeed, Compose services are healthy, and CI runs the documented gates. Native device launches are scheduled for Sprint 09.

**Out of scope** — All user-facing product features, provider access, production deployment and later tickets.

**Completion report** — List changed paths, commands and results, prerequisite evidence, remaining issues and any unverified checks.

## AF-025 Offline task creation and completion

**Status** — Accepted. See the [Sprint 02 review](SPRINT-02-REVIEW.md) for evidence and deferred physical-device checks.

**Prerequisites** — AF-021 task and project APIs, Sprint 01 account and device sessions, and working client builds.

**Specifications** — [Offline synchronization](../architecture/SYNC.md), [API](../architecture/API.md), and [product acceptance](../product/ACCEPTANCE.md).

**Scope** — Persist task creation and completion before submission on web, desktop, and mobile. Scope persisted operations and replay to the signed-in account. Retry in order with client-generated task IDs and idempotent completion. Stop a rejected queue at its first blocked operation and let the user explicitly discard it. Publish ordered task changes and deletion tombstones to the web workspace from PostgreSQL.

**Acceptance** — Queue changes with the API unavailable, restart the client, restore the same account, and replay each change once from the user's perspective. Verify that another account cannot view or replay these changes. Interrupt replay between submission and acknowledgement and verify that retry preserves a single task and completion. Verify that a rejected operation stays blocked across restart and an explicit discard resumes replay. Verify that two signed-in sessions converge after one session creates, updates, completes, or deletes a task. Check migration on an existing PostgreSQL database and run the supported client builds.

**Scheduled separately** — Mutations for other task fields and resource types, feed retention and cursor expiry, and native device launch under Sprint 09. Closed-browser operation and background mobile sync are outside this ticket.

## AF-031 Today workspace

**Status** — Accepted. The signed-in browser walkthrough, production web build, and 27 PostgreSQL integration tests passed.

**Specifications** — [Sprint 03 handoff](SPRINT-03-HANDOFF.md), [API](../architecture/API.md), and [screen inventory](../design/SCREEN_INVENTORY.md).

**Scope** — Open the Today view from the signed-in web workspace. Show the current date in the account's time zone, the day's saved plan in its saved order, and up to 50 tasks due that local day. Use UTC when the account has no time zone. Include loading, empty, signed-out, and recoverable error states. The plan link opens the same local date.

**Acceptance** — Verify account isolation, due tasks around midnight and DST transitions, deleted task exclusion, plan order, and UTC fallback. Walk through sign-in to Today, empty and populated views, retry after a failed request, and opening the same day's plan.

**Scheduled separately** — Calendar blocks, recurrence, provider access, and a task due-date editor.

## AF-032 Internal calendar and time blocks

**Status** — Accepted. The calendar browser walkthrough, production web build, and 29 PostgreSQL integration tests passed.

**Prerequisites** — Today API and workspace, task ownership checks, and account time zone preferences.

**Scope** — List the account's internal blocks for a selected local date. Create, edit, and delete one timed block at a time, optionally linked to an owned task. Use explicit start and end instants and require the end to follow the start. Include overlapping blocks that extend across midnight. Preserve task status and completion when any linked block moves or is deleted.

**Acceptance** — Verify same-account task links and other-account rejection, retry of task-block creation with the same client ID, stale version conflicts, empty calendar, and local date overlap across DST. Walk through create, move, inspect a linked task, and delete from the signed-in web client.

**Scheduled separately** — Recurring blocks, all-day events, provider sign-in and synchronization.

## AF-033 Recurring calendar blocks

**Status** — Accepted. The recurrence walkthrough, production web build, 30 PostgreSQL integration tests, and seven recurrence and date-window tests passed.

**Prerequisites** — Accepted local calendar blocks, independent task links, and account time zone preferences.

**Scope** — Repeat an internal block daily or weekly in the time zone captured at series creation. Keep an occurrence's identity based on its original date in the series time zone. Support viewing a single day, moving one occurrence, and cancelling one occurrence without changing other dates. Changing account time zone changes the view without rewriting existing series.

**Acceptance** — Verify daily and weekly rule boundaries, stable occurrence identity after a move, single-occurrence cancellation, gaps and repeats in local time, and reading the series from a different viewing time zone. Verify one account cannot edit another's series or exceptions.

**Scheduled separately** — Provider-owned recurrence, task recurrence, and advanced recurrence rules.

## AF-034 Google Calendar adapter

**Status** — Fixture implementation accepted. A Google Cloud project is required for live acceptance.

**Prerequisites** — Accepted AF-033 calendar behavior, an authenticated account, and explicit calendar consent separate from sign-in.

**Scope** — Add read-only access to the connected Google account's primary calendar. Use the minimum event-read scope. Keep grant credentials server-side. Fetch pages to completion and only advance the saved cursor after an atomic update. Restart from a full snapshot when the provider expires a cursor. Revoked and disconnected grants must stop local import and remove provider data from the account's calendar view.

**Acceptance** — Use local fixtures for denied consent, callback state ownership, valid and revoked grants, pagination, cancellation events, cursor expiry, transient failures, and disconnect. Confirm that no provider controls are enabled without a configured project. Record live acceptance separately.

**Scheduled separately** — External event writes, additional Google calendars, and other providers.

## AF-041 Goals and milestones

**Status** — Accepted. The goals browser walkthrough, production web build, and 32 PostgreSQL integration tests passed.

**Prerequisites** — Signed-in web workspace, account ownership rules, and the accepted Sprint 04 handoff.

**Scope** — Manage goals with a title, optional category, optional local target date, and explicit completion. Manage named milestones within an owned goal. Preserve milestone order and derive the completed and total counts from current milestones. Use client-generated IDs and optimistic versions.

**Acceptance** — Verify normal create, edit, complete, and delete flows, two-account isolation, concurrent or repeated creation with the same ID, stale updates, safe repeated milestone completion, and derived counts after deletion. Confirm milestone changes do not silently complete their parent goal.

**Scheduled separately** — Linked record contributions, measurements, and analytics rebuild.

## AF-042 Linked goal progress

**Status** — Accepted. Browser verification, the production web build, and 33 PostgreSQL integration tests passed.

**Prerequisites** — Accepted goals and milestones, and existing task and project ownership.

**Scope** — Link an owned task or project to a goal. A linked project contributes its current active tasks. Count a task once even if several links reach it. Derive the total and completed linked-task counts from task state, separately from milestones. Let users add or remove links and reflect unavailable records without changing the referenced record.

**Acceptance** — Verify typed database references, cross-account rejection, duplicate create retries, no double-counting through direct and project links, completed and deleted tasks, empty projects, and link removal. Walk through the linked progress shown on an existing goal.

**Scheduled separately** — Health and provider contributions, numeric measurements, and analytics snapshots.

## AF-043 Execution analytics

**Status** — Accepted. See the [Sprint 04 review](SPRINT-04-REVIEW.md).

**Prerequisites** — Accepted goal links, account-local date handling, and the authoritative task, habit, focus, plan, goal and milestone records.

**Scope** — Report task completions, habit check-ins, completed focus time, approved plans, goal completions, and milestone completions for daily, weekly, and monthly periods. Weeks start Monday. Use the saved account time zone for event timestamps and each stored local date for check-ins and plans. Rebuild persisted day snapshots over a bounded date range while retaining the source records.

**Acceptance** — Verify two-account isolation, period boundaries across DST, repeatable snapshot rebuild, and totals after source changes. Walk through switching periods and explicitly rebuilding the visible period from the signed-in web workspace.

**Scheduled separately** — Health and communication metrics and external analytics exports.

## AF-051 Workout sessions and sets

**Status** — Accepted. Browser verification, production build, and 35 PostgreSQL integration tests passed.

**Scope** — Create and finish private manual workout sessions. Save named exercise sets in order, with repetitions, a load in kilograms, or duration in seconds as appropriate. A retry uses the same client-generated IDs. Read completed sessions as workout history.

**Acceptance** — Verify account isolation, safe create and finish retries, chronological history, input bounds, and consistent set order. Exercise the signed-in workout logging flow in the browser.

**Scheduled separately** — Workout templates, shared catalogs, nutrition, and live health providers.

## AF-052 Nutrition logging

**Status** — Accepted. Browser verification, production build, and 36 PostgreSQL integration tests passed.

**Scope** — Create and edit owned foods with nutrients per serving. Log a food portion on a local date as breakfast, lunch, dinner, or a snack. Save the food name, serving description, and nutrients with each portion so edits to the catalog preserve past totals. Calculate daily energy and macro totals from the saved portions.

**Acceptance** — Verify ownership, decimal serving math, stable retries, removal, healthy empty states, and catalog edits preserving recorded totals. Walk through the signed-in browser workflow.

**Scheduled separately** — Provider food catalogs and nutrition targets.

## AF-053 Hydration and sleep

**Status** — Accepted. Browser verification, production build, and 37 PostgreSQL integration tests passed.

**Scope** — Log water in milliliters and sleep as an explicit start and end interval. Use client-generated IDs for safe retries and the account time zone to place entries on a calendar date. Show daily hydration volume and sleep duration. Each record retains its source timestamps.

**Acceptance** — Verify ownership, replay, removal, nonpositive measurement rejection, sleep across midnight and clock changes, and accurate daily totals on two dates. Walk through logging and reviewing both record types from the signed-in web workspace.

**Scheduled separately** — Advice, targets, and provider import.

## AF-054 Body measurements

**Status** — Accepted. Browser verification, production build, and 38 PostgreSQL integration tests passed.

**Scope** — Record private body weight in kilograms, waist in centimeters, and body fat as a percentage. Keep manual measurement timestamps and stable IDs. Display the date-ordered measurements for one type and the change between the first and latest records in the selected range.

**Acceptance** — Verify canonical units and input bounds, two-account isolation, stable retries, local date boundaries, removal, and the first-to-latest change. Walk through the signed-in measurement log.

**Scheduled separately** — Provider imports and interpretive or clinical recommendations.

## AF-055 Health provider readiness

**Status** — Accepted with fixtures. See the [Sprint 05 review](SPRINT-05-REVIEW.md).

**Scope** — Describe Apple HealthKit and Android Health Connect capabilities and bind provider access to explicit account and device consent. Exercise availability, denied permission, consent and revocation with fixtures. Keep unconfigured providers disabled and manual tracking available.

**Acceptance** — Verify platform and scope checks, account ownership, consent repair after newer revocation, and unavailable provider behavior. Preserve source and device attribution in the contract.

**Scheduled separately** — Native bridge installation, physical-device permission and import verification, and live health syncing.

## AF-061 Notes and version history

**Status** — Accepted. Browser verification, production build, and 42 PostgreSQL checks passed.

**Scope** — Create, read, edit and delete private plain-text notes. Store ordered revisions, reject stale writes, and restore an earlier revision as a new version. Use client-generated IDs for safe creation retries and preserve saved revisions across reloads.

**Acceptance** — Verify two-account isolation, duplicate creation replay, stale edits, revision order, restoring an earlier revision, and removal from the notes list. Walk through the signed-in editor and conflict recovery in the browser.

**Scheduled separately** — Collections, attachments, search, and device-wide offline convergence.

## AF-062 Note collections

**Status** — Accepted. Browser verification, production build, and 43 PostgreSQL integration and fixture checks passed.

**Scope** — Create and rename private collections, link or unlink owned notes, and review a collection's current members. A note can belong to more than one collection. Deleting a collection preserves each member note and its revision history.

**Acceptance** — Verify account isolation, a typed foreign key for membership, stable create and link retries, stale collection edits, and removing membership or deleting a collection. Walk through organizing and opening notes in a signed-in browser.

**Scheduled separately** — Nested collections, shared membership, attachments, and search.

## AF-063 Note attachments

**Status** — Accepted with local fixture storage. Browser verification, production web build, and 45 PostgreSQL integration and fixture checks passed.

**Scope** — Upload, list, download, and remove bounded private files on owned notes. Verify file signatures and safe download headers. Store files through a private storage adapter with a local fixture for review.

**Acceptance** — Test file type and size limits, concurrent and repeated writes, two-account isolation, downloads, and removal. Verify that failed persistence cannot expose a file and that deleted notes no longer expose their attachments.

## AF-064 Note search

**Status** — Accepted. Browser verification, production web build, and 46 PostgreSQL integration and fixture checks passed.

**Scope** — Find current owned notes by title or body. Rank title matches ahead of body-only matches, use stable ordering, and limit the returned results. Open each result in the notes editor.

**Acceptance** — Verify matching and ranking, empty or invalid input, account isolation, updated and deleted notes, and navigation from a search result in a signed-in browser.

## AF-071 Copilot conversations

**Status** — Accepted with a local provider fixture. Browser verification, production web build, and 48 PostgreSQL integration and fixture checks passed.

**Scope** — Persist private conversations, submit messages, and surface replies from a provider-neutral gateway. Use a deterministic loopback fixture for development and review. Start with explicit user messages and a read-only Copilot flow.

**Acceptance** — Verify two-account isolation, retry-safe message submissions, ordered history, provider failures, and an accessible signed-in conversation flow.

## AF-072 Typed daily plan proposals

**Status** — Accepted. Browser verification, production web build, and 49 PostgreSQL integration and fixture checks passed. The reviewer verified account deletion after correcting the proposal item foreign key.

**Scope** — Generate and save a typed daily plan proposal for a selected date and time budget using the account's open tasks. Record the task and plan versions observed at generation. Show the proposal and its proposed time allocations without changing the daily plan.

**Acceptance** — Verify bounded input and output, account isolation, deterministic selection, version capture, safe replay, empty backlog handling, and that illustrating the proposal leaves tasks and daily plans unchanged.

## AF-073 Proposal approvals and application

**Status** — Accepted. Browser verification, production web build, and 51 PostgreSQL integration and fixture checks passed.

**Scope** — Let the owner approve a reviewed proposal for one specific daily plan draft. Bind the approval to that immutable proposal and expire it with the proposal. Apply an approved proposal at most once after rechecking task versions and the target plan version. Retain normal manual review for the resulting draft.

**Acceptance** — Verify missing, foreign, expired, empty and stale approvals fail closed. Verify concurrent approval and retries, refreshed task and plan state, atomic application, and the owner-confirmed workflow in a signed-in browser.

## AF-074 Proposal audit and recovery

**Status** — Accepted. Browser verification, upgrade backfill, production web build, and 52 PostgreSQL integration and fixture checks passed.

**Scope** — Keep an owner-visible history of proposal approvals, application results, and rejected operations. Record successful transitions in the same transaction as their state changes. Keep audit entries free of prompt and task text. Guide owners to regenerate a proposal after expiry or stale state.

**Acceptance** — Verify owner isolation, stable ordering and paging, retry behavior without duplicate successful transitions, rollback and retry evidence, and an accessible history and recovery flow.

## AF-081 Gmail consent and mailbox preview

**Status** — Accepted with a loopback Gmail fixture. Browser verification, production web build, and 53 PostgreSQL integration and fixture checks passed.

**Scope** — Add separate account consent for reading Gmail thread metadata. Use an opt-in loopback adapter with sample metadata to review connect, refresh, and disconnect. Keep provider access disabled by default and leave live Google setup pending.

**Acceptance** — Verify consent before read, two-account isolation, revocation, repeat refresh without duplicate threads, and a signed-in browser walkthrough. Production rejects attempts to enable the fixture.

## AF-082 Private email drafts

**Status** — Accepted. Browser verification, production web build, and 54 PostgreSQL checks passed.

**Scope** — Create, view, edit, and delete account-owned draft emails. Save recipients, subject, and plain-text body locally, even when the Gmail adapter is unavailable. Version drafts so a stale edit cannot overwrite a newer one.

**Acceptance** — Verify two-account isolation, bounded field validation, exact creation retries, stale edit handling, deletion, persistence after reload, and a signed-in browser walkthrough.

## AF-083 Follow-up reminders

**Status** — Accepted. Browser verification, production build, and 55 PostgreSQL checks passed.

**Scope** — Schedule reminders against owned email drafts, reschedule them in the account time zone, and mark them done or reopen them. Keep reminders private and remove them when their draft is deleted.

**Acceptance** — Verify ownership, time-zone conversion, stale mutation handling, draft deletion, and the signed-in workflow.

## AF-084 Send approval and recovery

**Status** — Accepted with simulated delivery. Browser verification, production build, and 57 PostgreSQL checks passed.

**Scope** — Use a separately consented, opt-in loopback delivery fixture. Approve a specific version of an owned draft, then explicitly submit it for simulated delivery. Persist a single receipt and make an unsuccessful fixture delivery retryable. Keep live Gmail sending disabled.

**Acceptance** — Verify separate consent, ownership, version binding, refusal of incomplete drafts, replay without duplicate delivery, revocation, failure recovery, and browser confirmation.

## AF-091 Native launch verification

**Status** — Accepted for the tested Windows, macOS, iOS Simulator, and Android emulator runtimes.

**Scope** — Confirm packaged native clients launch on each available platform. Record the exact build and runtime evidence and identify unavailable device environments.

## AF-092 Task sync convergence

**Scope** — Verify restart, replay, rejection, and account isolation. Fix discrepancies between authoritative tasks and local projections.

## AF-093 Accessibility and end-to-end journeys

**Scope** — Verify keyboard focus, narrow layouts, landmarks, and signed-in workflows. Record route and platform coverage.

## AF-101 Operational health and staging handoff

**Status** — Local acceptance passed. Staging verification remains open.

**Scope** — Separate API process liveness from PostgreSQL readiness and document the remaining staging prerequisites.

**Acceptance** — Verify readiness against reachable and unavailable database endpoints. Liveness continues to respond during a database outage.

## AF-102 Backup and recovery

**Status** — Local fixture drill passed. Managed staging recovery remains open.

## AF-103 Security and performance

**Status** — Local audit and latency smoke completed. The Expo tooling advisory was patched and fingerprint generation passed. Staging load results remain open.

## AF-104 Release candidate

**Status** — Local workspace build passed. Staging deployment, signed artifacts, and operational approval remain open.

The revised planner uses the nine [approved previews](../design/reference/planner-v2) as its design reference. The web pilot uses saved timetable habits, goal periods and links, timed focus sessions, hydration logs, weekly resets, and imported device usage reports. Android native bundle and physical-device checks are recorded in the [handoff](SPRINT-10-HANDOFF.md).

## Later tickets

Define an ID, title, prerequisites and dependencies, specification references, implementation scope, database changes, API and client behavior, tests, acceptance, exclusions and completion report for each approved unit of work. The roadmap establishes their ordering.
