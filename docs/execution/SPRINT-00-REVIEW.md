# Sprint 00 review

**Decision** — Accepted. Native device launches are scheduled for Sprint 09, as approved on 21 November 2026.

- A fresh source copy passed the frozen install, formatting, lint, all five type checks and builds, and both HTTP smoke tests.
- The hosted Linux workspace job passed on commit `11a7b91`. It verified the web and API entry points, healthy PostgreSQL and Redis services, and the worker's startup and shutdown against Redis.
- Hosted Windows and macOS Tauri native builds passed. Expo exported Android and iOS bundles in the workspace job. The launch checks on desktop and mobile devices are recorded in Sprint 09.
- The first hosted run failed because Node setup attempted to use pnpm before Corepack enabled it. The replacement workflow disabled setup's automatic cache initialization and all three hosted jobs passed.

[Foundation CI run](https://github.com/almostalok/almostflow/actions/runs/44867838197)

Sprint 01 starts with AF-011. See the [Identity handoff](SPRINT-01-HANDOFF.md).
