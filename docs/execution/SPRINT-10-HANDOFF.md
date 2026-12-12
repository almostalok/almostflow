# Sprint 10 — Release readiness

**Status** — Active. Sprint 09 passed the tested native launch gates.

| Ticket | Deliverable                            | Review evidence                                                                                                                         |
| ------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| AF-101 | Operational health and staging handoff | Verify API process liveness, PostgreSQL readiness, and dependency failure handling. Document operational controls and staging evidence. |
| AF-102 | Backup and recovery                    | Restore an isolated fixture backup and verify migration history and representative data. Record recovery evidence.                      |
| AF-103 | Security and performance               | Review dependency advisories and measure representative workflows in the target environment.                                            |
| AF-104 | Release candidate                      | Verify release builds and staging smoke tests before operational approval.                                                              |

## Operational health

The API serves GET /health for process liveness and GET /ready for PostgreSQL connectivity. Both responses disable caching. Readiness returns HTTP 503 while PostgreSQL cannot be reached. The readiness probe checks connectivity. A deployment must also verify migration status before admitting traffic.

Monitor readiness failures and HTTP error rate and latency at the deployment boundary. Monitor PostgreSQL connectivity and backups through the managed database service, and worker connectivity through the worker process and Redis. Set alert destinations and service thresholds in the target environment. Keep database URLs, tokens, and user data out of probe responses and rollout evidence.

## First release scope

The budget is $0. Web and Android are the first release targets. Google sign-in remains deferred. The existing web session and Android email sign-in flows are the release smoke paths.

- Web staging needs a confirmed host for the web app, API, worker, PostgreSQL, and Redis. A private pilot can use an existing machine with fixture data. An internet-accessible pilot needs a confirmed no-cost host and HTTPS origins before deployment.
- The Android pilot needs an ARM64 APK built with the selected HTTPS API origin, signed with a pilot key kept outside the repository, and installed on a physical device. The CI smoke APK targets x86_64 and bundles a loopback API origin. Keep signing keys and passphrases outside the repository and CI artifacts.
- On the phone, sign in with a fixture account, create or update a task offline, restart the app while offline, then reconnect. Verify that the pending change survives restart, appears once on the web, and clears from the Android queue.
- Google Play distribution requires an existing eligible Play Console account to stay within the $0 budget. A direct install over ADB can validate the Android pilot on a test phone.

## Staging and release gates

A staging environment needs a deployment target and isolated PostgreSQL and Redis instances. Configure the production origin and secret settings outside the repository. Deploy and verify migrations, check the worker connection and API probes, and use fixture accounts for signed-in smoke and latency checks. Record the deployed revision, environment, and results before approving release builds. Keep live Google capabilities disabled until provider testing is authorized.

Android sign-in screen verification passed on the hosted emulator. See the [Sprint 09 handoff](SPRINT-09-HANDOFF.md). The staging API smoke command is in the [infrastructure runbook](../../infra/README.md).

## Private web pilot

The Windows pilot serves web and API traffic on IPv4 loopback. The production web bundle targets the local API. The pilot database has all 32 migrations and uses fixture data. The worker and physical Android installation are still open.

The Calendar now has a responsive week selector, previous and next week controls, and shortcuts to today and a specific date. Dates and disambiguated time inputs use the account time zone. A signed-in Edge walkthrough verified onboarding, creating a task, linking it to a recurring block, editing the occurrence, reloading, and cancelling it while keeping the task. Layout checks passed at 320, 390, and 1440 pixels. The same run exercised habit check-in persistence and generated a local Copilot proposal. Eighteen additional routes passed navigation smoke checks.

The first regression run exposed incomplete time zone data in the portable PostgreSQL distribution used by the pilot. Habit check-in and Copilot proposals failed on valid IANA zone IDs. After restoring the missing zone files and restarting the pilot database, both workflows passed and all 86 automated checks passed against a separate fresh database.

## Shared UI kit release review

The [UI kit](../design/UI_KIT.md) includes the original approved reference, bundled font and license, editable icon paths, and shared clock glyphs. The web workspace uses the same dark surfaces and bottom dock on every module. Android adopts the shared icon and clock assets, while the Tauri frontend consumes the same stylesheet and font.

- The Edge review covered 22 web routes, narrow-screen overflow at 320 pixels, dock navigation, keyboard focus recovery, task and note capture on their destination routes, and the signed-in Today workflow.
- The production web build, Android bundle export, Android SVG module autolinking, Tauri frontend build, and 86 automated checks passed. The PostgreSQL restore drill restored all 32 migrations and verified fixture data and integrity rules.
- The follow-up audit passed after updating affected `cross-spawn` installs to 7.1.0 and Expo CLI's `node-forge` to 1.4.4.
- Android installation and offline sync still need a physical device. The Windows native executable rebuild reached the Rust compile but the host lacks the MSVC linker. The staging worker, managed recovery and signed release gates remain open.

The visual regression follow-up aligned all 12 desktop regions and four narrow-web card heights within 2 CSS pixels of the approved reference measurements. The live pilot also passed capture validation, task capture, workspace navigation, and focus start and stop. The Android export and the generated Inter font-family configuration passed local checks. A native install and screenshot are still required for Android visual parity.

## Workspace usability review

The web workspace shares its module headers, focus and color tokens, dock, and original Almostflow mark. The searchable menu supports keyboard navigation and restores focus when dismissed. Tasks gained project and title filters and editable deadlines in the account time zone. The workout logger preserves exercise inputs between sets and saves completed sessions in history. Notes support keyboard saving, and the focus timer shows elapsed time and linked task context.

Run `node tests/workspace-browser.mjs` from the root against a loopback pilot built with `NEXT_PUBLIC_ALMOSTFLOW_API_ORIGIN=http://127.0.0.1:3001`. The test creates a fixture account and checks capture recovery, task deadline persistence and offline replay, focus, note saving, and workout logging. It checks all 22 web routes at 320 CSS pixels and runs automated WCAG 2.0 and 2.1 A/AA rules. The Today reference check and all 86 integration and fixture checks passed. Lint, formatting, and the workspace dependency audit passed.

Android type checking and bundle export passed with the new launcher icon, motion preference handling, and schedule loading, empty and retry states. A phone was unavailable for USB installation, visual checks, and offline replay. Production rollout still requires the deployment and signing checks above.

## Three-card planner

Home now shows Agenda, Calendar, and To-do. Each card opens independently. The Home calendar shows meeting and appointment details for the selected date and updates Agenda while To-do stays on the account's current day. The full calendar has Day, Week, and Schedule views with the internal Work and Personal calendars.

Daily-plan approval sets each open task's planned day and estimate. Reservation suggests a free interval between 08:00 and 22:00 in the account's time zone. A task without an estimate uses 30 minutes. Weekly review reports Agenda check-offs per occurrence independently of tasks.

The loopback pilot passed the browser workflow, visual layout at 320–1672 pixels, and automated accessibility checks across 22 routes. Fresh PostgreSQL applied 33 migrations and passed 86 automated checks. Android type checking and bundle export passed. A USB-connected Android device is required for install, TalkBack, and device sync verification. Google Calendar setup remains deferred.

## Nine-screen planner release

The web pilot renders the approved Home, Habits, To-do, Calendar, Goals, Screen Time, Focus Mode, Water, and Weekly Reset layouts with the bundled Inter font. The Home geometry comparison uses the 1586 × 992 reference viewport. The Android client uses the same brand assets and a narrow-screen layout. The build exports an Android bundle. USB installation and on-device visual verification remain open.

Fresh PostgreSQL applied 37 migrations and passed 86 automated checks. The browser walkthrough passed functional and accessibility checks across 23 routes. The visual fixture captured all nine planner views and passed Home layout and keyboard focus checks.

Screen Time currently accepts device reports through the account-scoped API and web import. Automatic Windows and Android data collection remains open. Browser hydration reminders run when Today is open and notification permission is granted. Native background reminders remain open.

## Dependency review

The Prisma CLI configuration path now resolves Effect 3.22.1 through a scoped override. The full workspace audit reports no high or critical advisories. Expo fingerprint tooling now resolves minimatch 11.0.9 through a scoped override. A frozen install, Expo fingerprint generation, Android and iOS bundle exports, and the workspace dependency audit passed. Native launch verification still uses the release gates below.

## Local verification results

- All 58 integration and fixture checks passed on fresh PostgreSQL with all 32 migrations. The readiness test verified HTTP 200 against the migrated database and HTTP 503 against an unavailable endpoint. Process liveness still returned HTTP 200 in the failure case.
- The worker accepts `REDIS_URL` for authenticated Redis and optional TLS via `rediss:`. A loopback protocol fixture verified authentication and database selection. Managed Redis TLS and worker restart behavior still need staging evidence.
- The [restore drill](../../infra/README.md) restored all 32 migrations and synthetic project, task, note, and revision records on PostgreSQL 17.12. The restored foreign key rejected a cross-account link and the trigger rejected mutation of an immutable revision.
- A loopback smoke seeded 25 tasks and sampled 30 sequential requests per route after five warmups. The reusable smoke command observed p95 of 1.2 ms for liveness, 0.9 ms for readiness, 1.3 ms for the account endpoint, 2.5 ms for the task list, and 2.4 ms for Today. This run used a small synthetic dataset on one machine. Staging load and latency targets remain open.
- The workspace build passed for the API, worker, web, desktop frontend, contracts, and Android/iOS JavaScript exports. Signed native builds and staging rollout remain open.

## Hosted verification

The [Android emulator launch check](https://github.com/almostalok/almostflow/actions/runs/46812080493) passed using the existing APK. [Foundation CI](https://github.com/almostalok/almostflow/actions/runs/46812108426) passed on commit `888c4b4` across the workspace, Windows desktop, and macOS desktop jobs.

## Production-mode session rehearsal

A focused loopback integration test on fresh PostgreSQL passed with production settings and a simulated HTTPS web origin. It verified Secure, HttpOnly, SameSite=Strict host-only cookies, CORS, rejection of logout from an unapproved origin, and session revocation. A separate Edge run used a temporary HTTPS reverse proxy on loopback and an isolated profile with trust limited to the fixture certificate key. Edge stored both restricted session cookies, sent them after reload, and lost account access after sign-out. Public certificate trust and deployed browser behavior remain staging checks.

## Local release candidate

Built from `82943aa306a5afc6b2b5c9b96ec27940982f2ebb` with `corepack pnpm build --force`. All six workspace build tasks completed with Turbo's cache bypassed. The API and web startup smoke passed after extending the local startup deadline to 45 seconds. Lint, formatting, the six mobile queue tests, and the dependency audit passed. All 59 integration and fixture checks passed after applying 32 migrations to fresh PostgreSQL.

The exported Hermes bundles had these SHA-256 hashes. Native application packages and signatures are checked separately.

| Export  | SHA-256                                                            |
| ------- | ------------------------------------------------------------------ |
| Android | `8ebde43e0325d3a960da86926429f78d76560ef0c381a737dfb87fbaaf9f51ee` |
| iOS     | `71d62128d5ddfa7c823f30d14d600abbbfa6ff71d3d20a83f076ef2fd2810f72` |

## Planner UX audit

The web pilot was checked with fresh signed-in fixture accounts at 320, 768, and 1280 CSS pixels across 23 routes. Populated planner fixtures also exercised desktop and phone dialogs, keyboard focus return, and the approved Home card positions. The browser scripts check overflow, accessible names, and automated WCAG 2.2 AA rules.

- Calendar headings open the selected day, short events show their title, and event edits check the dates entered in the form across calendar months. Web and Android share the overlap check.
- The habits timetable opens on the selected day. Web check-offs support concurrent writes to separate cells, with an independent rollback for a failed write.
- To-do brings planning controls into view after a task is selected. Inbox and Upcoming follow the task queue and show task-sync feedback inside the expanded view.
- Water logs offer a retry after a failed read. Web reminder delivery runs across the open workspace. Importing screen time confirms the device and date and shows the imported period.

Android type checking and the Android bundle export passed. Physical device interaction and OS notification delivery still need device verification.
