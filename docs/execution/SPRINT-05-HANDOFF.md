# Sprint 05 — Health tracking handoff

**Status** — Implementation accepted. See the [Sprint 05 review](SPRINT-05-REVIEW.md).

**Objective** — Give users a signed-in workspace for logging workouts, nutrition, hydration, sleep, and body metrics with consistent units and reliable history.

## Work order

| Ticket | Deliverable               | Review evidence                                                                                                 |
| ------ | ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| AF-051 | Workout sessions and sets | Verify owned sessions, timestamp validation, restorable ordering, unit normalization, and safe retries on sets. |
| AF-052 | Nutrition logging         | Verify manual foods and meals, serving math, saved nutrient snapshots, and historical totals after food edits.  |
| AF-053 | Hydration and sleep       | Verify append-only hydration entries, local dates, cross-midnight sleep and retry-safe submission.              |
| AF-054 | Body metrics              | Verify canonical units, input boundaries, and trend calculations over owned measurements.                       |
| AF-055 | Health provider readiness | Verify capability and consent fixtures and keep unconfigured providers disabled.                                |

## Prerequisites and review

Use the accepted identity, date, and reporting contracts. Health records are private to the account. Verify domain-level input, history, and access with two accounts. Run the signed-in workflow and API checks before moving to the next ticket. Native health bridges and live device verification follow the applicable platform gates.

## Specifications

- [Data model](../architecture/DATA_MODEL.md)
- [API](../architecture/API.md)
- [Integrations](../architecture/INTEGRATIONS.md)
- [Security](../security/THREAT_MODEL.md)

## AF-051 review

Workout logging passed the signed-in browser walkthrough from Today through start, ordered repetition and duration sets, finish, reload, and history. All 35 fresh PostgreSQL integration tests passed with 16 migrations, including ownership, concurrent retries, measurement validation, and history pagination. The production web build, lint, format checks and API build passed.

## AF-052 review

The nutrition browser walkthrough verified creating a food, logging fractional servings, editing the catalog, preserving earlier totals, removing a portion, and reloading the day's log. All 36 integration tests passed with fresh PostgreSQL and 17 migrations. Tests covered ownership, decimal math, exact retries, historical snapshots, and removal. The production web build, API build, lint, and formatting passed.

## AF-053 review

The browser walkthrough confirmed different water totals on adjacent dates, bedtime and wake time across midnight, removal, and reload. Thirty-seven integration tests passed on fresh PostgreSQL with 18 migrations. Tests verified owner isolation, retry behavior, UTC fallback, timestamp preservation, exact daylight-saving boundaries, and spring-forward sleep duration. The production web build and lint and formatting checks passed.

## AF-054 review

The browser verified weight and waist entries, exact change between dates, type filtering, removal, and reload. All 38 integration tests passed on fresh PostgreSQL with 19 migrations, including canonical units, input bounds, owner isolation, repeated midnight, decimal arithmetic, and exact retries. Production build, lint and formatting passed.
