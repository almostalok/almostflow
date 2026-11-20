# Implementation tickets

## AF-000 Repository foundation

**Status** — In review. Workspace and app build checks passed. Live services, native launches and CI remain open. See the [Sprint 00 review](SPRINT-00-REVIEW.md).

**Prerequisites** — Git, compatible Node and pnpm, Docker with Compose, a supported Tauri toolchain (Windows C++ build tools and WebView2 on Windows), and platform test tooling for Expo. Check the versions against official framework requirements when scaffolding.

**Local preflight** — Git 2.56.0, Node 24.22.1, npm 11.19.1, Rust and Cargo 1.100.0 were available. pnpm 10.34.9 runs through Corepack. Docker and adb were unavailable on PATH. The Windows native toolchain, emulators and CI remain unverified.

**Specification references** — [System](../architecture/SYSTEM.md), [test plan](../testing/TEST_PLAN.md), [roadmap](ROADMAP.md).

**Scope** — Initialize Git and the pnpm/Turborepo workspace. Scaffold Next.js, Tauri/React, Expo, NestJS and worker apps and the shared packages. Configure reproducible dependency installs, TypeScript, linting, formatting, CI and local commands. Start PostgreSQL and Redis locally through Compose. Validate all applicable framework entry points.

**Data and behavior** — PostgreSQL and Redis local health checks only. No product migrations or business APIs. App shells and service startup are sufficient for this ticket.

**Acceptance** — A clean checkout installs from a committed lockfile, workspace checks and applicable builds pass, all five app entry points smoke-test, Compose services are healthy and CI runs the documented gates. Report platform checks per platform.

**Out of scope** — All user-facing product features, provider access, production deployment and later tickets.

**Completion report** — List changed paths, commands and results, prerequisite evidence, remaining issues and any unverified checks.

## Later tickets

Define an ID, title, prerequisites and dependencies, specification references, implementation scope, database changes, API and client behavior, tests, acceptance, exclusions and completion report for each approved unit of work. The roadmap establishes their ordering.
