# Test plan

## 1. Development environments

| Environment | Purpose                                    |
| ----------- | ------------------------------------------ |
| Local       | Development with Docker-based dependencies |
| Test        | Automated integration and E2E testing      |
| Staging     | Production-like validation                 |
| Production  | Live application and managed services      |

Each environment must have isolated credentials, databases and integration configurations.

## 2. CI/CD pipeline

Every pull request must pass:

1. TypeScript type checking.
2. ESLint and formatting checks.
3. Unit tests.
4. Integration tests.
5. Database migration validation.
6. Dependency and secret scanning.
7. Production builds for affected applications.
8. Relevant E2E and accessibility tests.

Production deployment additionally requires staging verification and migration compatibility checks.

## 3. Testing strategy

| Test layer        | Tools                                | Coverage                              |
| ----------------- | ------------------------------------ | ------------------------------------- |
| Unit              | Vitest/Jest                          | Domain logic and utilities            |
| API integration   | NestJS test tooling                  | Services, authorization, database     |
| Web E2E           | Playwright                           | Browser journeys                      |
| Desktop E2E       | Tauri-compatible testing             | Native windows and interactions       |
| Mobile E2E        | Maestro or Detox                     | Android/iOS workflows                 |
| Accessibility     | axe + manual testing                 | Keyboard, labels, contrast            |
| Visual regression | Playwright screenshots               | Approved screen references            |
| Load              | k6                                   | API, synchronization, background jobs |
| Security          | Dependency scanners + targeted tests | Auth, ownership, input validation     |

Coverage targets should prioritize critical domain behavior rather than maximizing a single percentage.

## 4. Engineering quality gates

Gate 0

**Repository foundation**

Monorepo, tooling, environments and CI pass

Gate 1

**Identity and account**

Authentication, sessions, devices and authorization pass

Gate 2

**Core execution**

Tasks, projects, routines and daily planning work end-to-end

Gate 3

**Calendar and goals**

Scheduling, recurrence, goal linking and analytics pass

Gate 4

**Health and knowledge**

Workout, nutrition, hydration, sleep and notes pass

Gate 5

**AI and integrations**

Copilot, approved agent actions and supported provider connections pass

Gate 6

**Cross-platform release**

Web, desktop and mobile sync, E2E, security and release tests pass

## 5. Definition of Done

A feature is complete only when:

- Database schema and migrations are implemented.
- APIs validate inputs and enforce authorization.
- UI follows the approved design system.
- All advertised interactions function.
- Offline and synchronization behavior is implemented where applicable.
- Loading, empty, error and success states exist.
- Relevant automated tests pass.
- Accessibility requirements are verified.
- Documentation is updated.
- No critical or high-severity security issues remain unresolved.

AF-000 checks include workspace installation from a frozen lockfile, lint, format, types, framework smoke checks, builds, Compose health and CI. Record unavailable platform checks separately.
