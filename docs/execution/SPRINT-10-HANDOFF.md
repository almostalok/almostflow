# Sprint 10 — Release readiness

**Status** — Active. Sprint 09 Android visual verification remains open.

| Ticket | Deliverable                            | Review evidence                                                                                                                         |
| ------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| AF-101 | Operational health and staging handoff | Verify API process liveness, PostgreSQL readiness, and dependency failure handling. Document operational controls and staging evidence. |
| AF-102 | Backup and recovery                    | Restore an isolated fixture backup and verify migration history and representative data. Record recovery evidence.                      |
| AF-103 | Security and performance               | Review dependency advisories and measure representative workflows in the target environment.                                            |
| AF-104 | Release candidate                      | Verify release builds and staging smoke tests before operational approval.                                                              |

## Operational health

The API serves GET /health for process liveness and GET /ready for PostgreSQL connectivity. Both responses disable caching. Readiness returns HTTP 503 while PostgreSQL cannot be reached. The readiness probe checks connectivity. A deployment must also verify migration status before admitting traffic.

Monitor readiness failures and HTTP error rate and latency at the deployment boundary. Monitor PostgreSQL connectivity and backups through the managed database service, and worker connectivity through the worker process and Redis. Set alert destinations and service thresholds in the target environment. Keep database URLs, tokens, and user data out of probe responses and rollout evidence.

## Staging and release gates

A staging environment needs a deployment target and isolated PostgreSQL and Redis instances. Configure the production origin and secret settings outside the repository. Deploy and verify migrations, check the worker connection and API probes, and use fixture accounts for signed-in smoke and latency checks. Record the deployed revision, environment, and results before approving release builds. Keep live Google capabilities disabled until provider testing is authorized.

Android sign-in screen verification and hosted CI are deferred until the GitHub Actions allowance resets. See the [Sprint 09 handoff](SPRINT-09-HANDOFF.md). The staging API smoke command is in the [infrastructure runbook](../../infra/README.md).

## Dependency review

The Prisma CLI configuration path now resolves Effect 3.22.1 through a scoped override. The full workspace audit reports no high or critical advisories. Expo fingerprint tooling now resolves minimatch 11.0.9 through a scoped override. A frozen install, Expo fingerprint generation, Android and iOS bundle exports, and the workspace dependency audit passed. Native launch verification still uses the release gates below.

## Local verification results

- All 58 integration and fixture checks passed on fresh PostgreSQL with all 32 migrations. The readiness test verified HTTP 200 against the migrated database and HTTP 503 against an unavailable endpoint. Process liveness still returned HTTP 200 in the failure case.
- The worker accepts `REDIS_URL` for authenticated Redis and optional TLS via `rediss:`. A loopback protocol fixture verified authentication and database selection. Managed Redis TLS and worker restart behavior still need staging evidence.
- The [restore drill](../../infra/README.md) restored all 32 migrations and synthetic project, task, note, and revision records on PostgreSQL 17.12. The restored foreign key rejected a cross-account link and the trigger rejected mutation of an immutable revision.
- A loopback smoke seeded 25 tasks and sampled 30 sequential requests per route after five warmups. The reusable smoke command observed p95 of 1.2 ms for liveness, 0.9 ms for readiness, 1.3 ms for the account endpoint, 2.5 ms for the task list, and 2.4 ms for Today. This run used a small synthetic dataset on one machine. Staging load and latency targets remain open.
- The workspace build passed for the API, worker, web, desktop frontend, contracts, and Android/iOS JavaScript exports. Signed native builds and staging rollout remain open.

## Deferred hosted verification

The Android visual check and Foundation CI remain deferred. Foundation can be started manually when the account's Actions allowance is available. For Android, reuse the existing APK artifact when it is still available. If it has expired, the Android workflow can rebuild it before launching the emulator.

## Production-mode session rehearsal

A focused loopback integration test on fresh PostgreSQL passed with production settings and a simulated HTTPS web origin. It verified Secure, HttpOnly, SameSite=Strict host-only cookies, CORS, rejection of logout from an unapproved origin, and session revocation. A separate Edge run used a temporary HTTPS reverse proxy on loopback and an isolated profile with trust limited to the fixture certificate key. Edge stored both restricted session cookies, sent them after reload, and lost account access after sign-out. Public certificate trust and deployed browser behavior remain staging checks.

## Local release candidate

Built from `82943aa306a5afc6b2b5c9b96ec27940982f2ebb` with `corepack pnpm build --force`. All six workspace build tasks completed with Turbo's cache bypassed. The API and web startup smoke passed after extending the local startup deadline to 45 seconds. Lint, formatting, the six mobile queue tests, and the dependency audit passed. All 59 integration and fixture checks passed after applying 32 migrations to fresh PostgreSQL.

The exported Hermes bundles had these SHA-256 hashes. Native application packages and signatures are checked separately.

| Export  | SHA-256                                                            |
| ------- | ------------------------------------------------------------------ |
| Android | `8ebde43e0325d3a960da86926429f78d76560ef0c381a737dfb87fbaaf9f51ee` |
| iOS     | `71d62128d5ddfa7c823f30d14d600abbbfa6ff71d3d20a83f076ef2fd2810f72` |
