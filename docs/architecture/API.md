# API outline

## 8. API standards

All first-party APIs will be versioned under `/v1`.

The initial architecture will use REST for most application operations, with WebSockets for invalidation and selected live events.

Standard response:

```json
{
  "data": {},
  "meta": {
    "requestId": "req_example"
  }
}
```

Standard error:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "This record was updated on another device.",
    "details": {},
    "requestId": "req_example"
  }
}
```

Mutation requests must support stable idempotency keys where retries could duplicate records or actions.

## 9. Core endpoint inventory

| Domain          | Endpoints                                                         |
| --------------- | ----------------------------------------------------------------- |
| Auth            | `/v1/auth/register`, `/login`, `/refresh`, `/logout`, `/sessions` |
| Profile         | `/v1/me`, `/v1/me/preferences`, `/v1/me/devices`                  |
| Dashboard       | `/v1/home/today`, `/v1/home/briefing`                             |
| Calendar        | `/v1/calendars`, `/v1/events`, `/v1/events/:id`                   |
| Tasks           | `/v1/tasks`, `/v1/tasks/:id`, `/v1/tasks/:id/complete`            |
| Projects        | `/v1/projects`, `/v1/projects/:id`, `/v1/projects/:id/milestones` |
| Habits          | `/v1/habits`, `/v1/habits/:id/occurrences`                        |
| Daily planning  | `/v1/daily-plans/:date`, `/v1/daily-plans/:date/approve`          |
| Focus           | `/v1/focus-sessions`, `/v1/focus-sessions/:id`                    |
| Goals           | `/v1/goals`, `/v1/goals/:id`, `/v1/goals/:id/measurements`        |
| Analytics       | `/v1/analytics/daily`, `/weekly`, `/monthly`                      |
| Workouts        | `/v1/workouts/plans`, `/sessions`, `/exercises`                   |
| Nutrition       | `/v1/nutrition/foods`, `/meals`, `/targets`                       |
| Health          | `/v1/health/water`, `/sleep`, `/body-measurements`                |
| Notes           | `/v1/notes`, `/v1/notes/:id`, `/v1/collections`                   |
| Integrations    | `/v1/integrations`, `/v1/integrations/:provider/connect`          |
| Communications  | `/v1/communications/threads`, `/drafts`, `/follow-ups`            |
| AI              | `/v1/ai/conversations`, `/v1/ai/agent-runs`, `/v1/ai/approvals`   |
| Sync            | `/v1/sync/push`, `/v1/sync/pull`, `/v1/sync/status`               |
| Notifications   | `/v1/notifications`, `/v1/notifications/preferences`              |
| Data management | `/v1/data-exports`, `/v1/account/deletion-requests`               |

This is the endpoint inventory, not yet the complete OpenAPI contract. Request/response schemas, validation rules and authorization policies will be generated from shared typed contracts during the engineering specification phase.

## 10. Authentication architecture

The recommended authentication model is:

- Email/password with a strong password hashing algorithm such as Argon2id.
- Google OAuth through authorization code flow with PKCE where applicable.
- Short-lived access credentials.
- Rotating refresh tokens with reuse detection.
- HttpOnly secure cookies for web sessions.
- Platform secure storage for native credentials.
- Device/session management and revocation.
- Rate limiting for login and recovery.
- Optional MFA, with a defined recovery flow.

Native desktop and mobile sign-in should use system-browser authentication rather than embedding provider credentials inside an application WebView.

Session revocation must invalidate refresh capability and prevent further authorized API operations according to the session model.

Define methods, schemas, authorization rules, native callbacks and OpenAPI per ticket before feature implementation.
