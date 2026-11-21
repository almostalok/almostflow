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

## Later tickets

Define an ID, title, prerequisites and dependencies, specification references, implementation scope, database changes, API and client behavior, tests, acceptance, exclusions and completion report for each approved unit of work. The roadmap establishes their ordering.
