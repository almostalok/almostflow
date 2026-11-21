# Sprint 01 — Identity handoff

**Status** — Active. AF-011 passed on clean PostgreSQL. AF-012 password and session integration tests passed locally and in hosted PostgreSQL. AF-013 web callback passes simulated Google and PostgreSQL integration tests. Web registration, sign-in, session restoration, and sign-out passed browser checks against PostgreSQL. The new design baseline is approved. Web onboarding saves display name and time zone, resumes after reload, and passed browser and PostgreSQL tests. Mobile password sign-in and onboarding export for Android and iOS and passed PostgreSQL testing with a simulated secure vault. Desktop password and onboarding screens are implemented. Native Google sign-in is implemented across the API, Android and iOS client, and desktop client. Simulated OAuth and PostgreSQL tests passed. A browser test verified that the web device manager revokes a separate desktop session. Profile name and time zone can be edited after setup on all three clients. Native device and live provider verification remain open. Live Google verification requires a registered Google Cloud OAuth client.

Next sprint: [Core execution handoff](SPRINT-02-HANDOFF.md).

## Work order

| Ticket | Deliverable                                              | Acceptance                                                                                                                   |
| ------ | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| AF-011 | Prisma identity migration and shared API schemas         | Unique account identity, valid ownership relationships, migration applies from empty PostgreSQL                              |
| AF-012 | Email/password, session rotation and device revocation   | Generic authentication errors, refresh reuse handled transactionally, revoked sessions rejected, cross-account access denied |
| AF-013 | Google sign-in on web, desktop and mobile                | Browser flow, callback state and replay checks, expired and abandoned exchanges rejected                                     |
| AF-014 | Profile, preferences and onboarding on all three clients | Device settings persist, onboarding resumes after restart, keyboard and accessibility checks pass                            |

## Proposed contracts

- Use the existing `/v1/auth/register`, `/v1/auth/login`, `/v1/auth/refresh`, `/v1/auth/logout`, `/v1/auth/sessions` and `/v1/me` inventory. Add `DELETE /v1/auth/sessions/{id}` for revocation. Return owner-scoped session metadata and exclude token material from session listings.
- Persist the user, provider identity, device, session and issued refresh credential records. Constrain provider identities by provider and subject. Store password verifiers using Argon2id and refresh credentials as digests.
- Rotate renewal credentials in a transaction. A reused rotated credential revokes its session. Clients serialize refresh requests per session. Check active session state on authenticated operations so revocation takes effect across clients.
- Use HttpOnly cookies for web, with production Secure cookies and an explicit CSRF policy for state-changing requests. Keep native renewal credentials in platform secure storage. Native OAuth uses the system browser and PKCE.
- Bind Google OAuth state, nonce and PKCE to one authentication attempt. Identify a Google account by its provider subject and require authenticated account linking if an existing account would collide. Provider sign-in scopes cover identity only.

## Review before implementation

Finalize OpenAPI schemas, lifetimes and expiry policy, email verification and recovery, development OAuth client registrations and exact callback URLs, browser origin and cookie policy, native secure storage and onboarding fields. Recover approved onboarding design references before implementing its screens.

Use isolated PostgreSQL fixtures to test uniqueness, authorization, session expiry, concurrent refresh, reuse and revocation. Separate simulated OAuth acceptance tests from live provider acceptance. Record results per platform.

References: [System architecture](../architecture/SYSTEM.md), [API outline](../architecture/API.md), [data model](../architecture/DATA_MODEL.md), [OAuth native apps](https://www.rfc-editor.org/rfc/rfc8252.html), [OAuth security best practices](https://www.rfc-editor.org/rfc/rfc9700.html).
