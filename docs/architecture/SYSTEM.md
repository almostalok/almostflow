# System architecture

## 1. System boundaries

**Clients**

Next.js

Tauri

Expo

Local persistence · Outbox · Sync client · Shared contracts

**NestJS API**

Auth

Users

Planning

Tasks

Habits

Goals

Health

Knowledge

Connect

AI

Sync

Notifications

PostgreSQL

Redis

Object storage

The backend is the authority for ownership, permissions, data validation and conflict resolution. Clients may update local state optimistically but cannot bypass server rules.

## Frozen stack

Next.js and TypeScript for web, React and Tauri for desktop, React Native and Expo for mobile, NestJS modular monolith for API, PostgreSQL with Prisma, Redis and BullMQ for background jobs, pnpm and Turborepo for the monorepo, and managed deployment. Offline sync is cloud-authoritative. The AI gateway stays provider-independent.

## 3. Monorepo structure

```text
almostflow/
├── apps/
│   ├── web/
│   ├── desktop/
│   ├── mobile/
│   ├── api/
│   └── worker/
├── packages/
│   ├── ui/
│   ├── design-tokens/
│   ├── contracts/
│   ├── domain/
│   ├── api-client/
│   ├── sync/
│   ├── database/
│   ├── ai-tools/
│   └── config/
├── docs/
├── infra/
├── tests/
├── AGENTS.md
├── pnpm-workspace.yaml
└── turbo.json
```

We should share contracts, validation schemas, domain utilities and design tokens. We should not force native mobile components to reuse browser-specific implementations.

## 20. Non-functional targets

These are initial engineering targets, not measured guarantees.

| Metric                         | Initial target                                            |
| ------------------------------ | --------------------------------------------------------- |
| API availability               | 99.9% monthly target after production stabilization       |
| Standard API latency           | p95 under 300ms, excluding external/AI operations         |
| Home initial cached render     | Under 1 second on supported devices                       |
| Home fresh-data load           | p95 under 2 seconds on typical broadband                  |
| Task creation feedback         | Under 100ms locally                                       |
| Cross-device update visibility | Typically under 3 seconds when online                     |
| Offline queue durability       | No acknowledged local mutation lost on normal app restart |
| AI first response              | Streaming begins within 3 seconds where provider permits  |
| Background job retries         | Bounded, observable, idempotent                           |
| Accessibility                  | WCAG 2.2 AA target                                        |
| Recovery                       | Defined RPO/RTO with tested backups                       |
| Data export                    | Machine-readable formats                                  |
| Observability                  | Structured logs, traces, metrics and alerts               |

AI response time and synchronization targets depend on infrastructure, network conditions and provider performance. They must be validated under realistic load.
