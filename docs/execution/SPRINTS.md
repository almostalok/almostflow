# almostflow. Sprint plan

## Delivery and review

Sprint exit depends on evidence. Each handoff names its objective, prerequisite tickets, source specifications, deliverables, exclusions, tests and exit criteria. The implementer reports changed files, validation commands, results and blockers. The reviewer checks the diff against the handoff, runs the gate independently and returns findings with severity and reproduction steps. Fix findings and repeat until the gate passes. Record the accepted revision and evidence before handing off the next sprint. If a gate is blocked, complete independent work in the same sprint and record what would unblock it.

Start with AF-000. Later sprints remain queued until their dependency gates pass and their detailed contracts are ready. Dates and estimates follow once prerequisites and scope are verified.

| Sprint                        | Objective                                                                                     | Exit evidence                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00 / AF-000                   | Reproducible monorepo, five app entry points, shared packages, local PostgreSQL and Redis, CI | Frozen install, lint, format, types, tests, framework builds and smoke checks, healthy services, CI result                                               |
| 01 / Identity                 | Accounts, Google sign-in, sessions, devices, preferences and onboarding                       | Approved auth contract, device revocation test, ownership checks and onboarding across supported clients                                                 |
| 02 / Core execution           | Tasks, projects, habits, focus and night-before plans                                         | Approved data and offline mutation contracts, end-to-end workflows, restart and retry evidence                                                           |
| 03 / Home and calendar        | Today view, time blocks, recurrence and Google Calendar                                       | Time-zone and recurrence tests, consent and disconnect checks, task state independent of time-block moves                                                |
| 04 / Goals and analytics      | Goals, milestones, links and derived reporting                                                | Owned links only, correct totals and successful snapshot rebuild                                                                                         |
| 05 / Health                   | Workouts, nutrition, hydration, sleep and body metrics                                        | Units, historical nutrients and provenance tests, consent for any enabled health provider                                                                |
| 06 / Knowledge                | Notes, collections, attachments and search                                                    | Ownership, upload validation, note conflict handling and search tests                                                                                    |
| 07 / AI Copilot and Agent     | Authorized context, typed tools, approvals and audit                                          | Consent, approval binding, retry, recovery and audit tests                                                                                               |
| 08 / Communications           | Gmail integration, drafts and follow-ups                                                      | Consent and revocation evidence, approval before sends, retry without duplicate sends                                                                    |
| 09 / Cross-platform hardening | Native capabilities, sync convergence, accessibility and E2E                                  | Native launch checks on desktop and mobile, live Google sign-in, supported OS/device matrix, recovery and accessibility evidence, platform journeys pass |
| 10 / Release readiness        | Managed services, monitoring, backups, performance and release builds                         | Staging validation, restore drill, release builds and operational approval                                                                               |

## Sprint 00 handoff

- **AF-000.1 Workspace** — Pin the toolchain, resolve dependencies and provide frozen-install and task commands.
- **AF-000.2 App shells** — Wire Next.js, Tauri/React, Expo, NestJS and the worker through their normal entry points. Add smoke checks. Keep product routes and business logic for their assigned sprints.
- **AF-000.3 Local services** — Add PostgreSQL and Redis Compose services with loopback-only ports, development credentials and health checks. Verify startup, health and shutdown.
- **AF-000.4 Quality gates** — Configure shared lint, formatting, type checking and CI. Document native platform checks and verify an install and build from a clean checkout.

Use [AGENTS.md](../../AGENTS.md), the [AF-000 ticket](TICKETS.md), the [system architecture](../architecture/SYSTEM.md) and the [test plan](../testing/TEST_PLAN.md). Review the local infrastructure and toolchain first so app scaffolding has a reproducible base. CI verification requires an available runner. Windows, macOS, Android and iOS checks should record the platform and environment actually used.

## Decisions before feature work

Recover the earlier approved product and design references. Settle feature-level schema, OpenAPI, OAuth, sync, AI permission and provider contracts in their relevant sprint. Keep open decisions visible in the sprint handoff and review the impacted scope before implementation.
