# Integrations

## 17. Integration architecture

External providers will be accessed through adapters.

```text
Integration Service
  ├── Google Calendar Adapter
  ├── Gmail Adapter
  ├── Apple Health Adapter (native bridge)
  ├── Android Health Connect Adapter
  ├── Notification Adapter
  └── Future Provider Adapters
```

Each adapter needs a capability declaration, OAuth/permission flow where applicable, synchronization cursor, rate-limit handling, retry policy, disconnect behavior and provider-specific error mapping.

## 18. Integration feasibility

| Integration           | Approach                                                    |
| --------------------- | ----------------------------------------------------------- |
| Google Calendar       | OAuth + Calendar API                                        |
| Gmail                 | OAuth + Gmail API                                           |
| Apple Health          | HealthKit through supported iOS native integration          |
| Android health        | Health Connect through supported Android integration        |
| WhatsApp personal     | No unrestricted official personal-inbox integration assumed |
| WhatsApp Business     | Evaluate official Business Platform and eligibility         |
| Android SMS           | Restricted; requires policy and permission feasibility      |
| iOS SMS               | No general third-party inbox access assumed                 |
| Push notifications    | Platform-specific push services                             |
| Desktop notifications | Tauri/native OS integration                                 |

Health and communication integrations should be feature-gated until permissions, provider policies and platform limitations are validated.

Before enabling a provider, confirm eligibility, minimum scopes, consent, revocation and sync behavior.

## AF-034 Google Calendar access

The first adapter requests primary-calendar event read access through a consent flow separate from account sign-in. Google Calendar and its OAuth project remain disabled in the local environment. Provider fixtures exercise token expiry, paginated pull, deleted events, and full recovery after an invalid cursor.

Use Google's events list and synchronization protocols. Keep list parameters stable while a cursor is in use. Apply a completed pull and its new cursor together. Treat revoked access as a disconnected source and stop importing data. [Events list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [incremental synchronization](https://developers.google.com/workspace/calendar/api/guides/sync), [web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).

Configure the adapter only after a separate Google Calendar OAuth project is available. Set `AUTH_GOOGLE_CALENDAR_CLIENT_ID`, `AUTH_GOOGLE_CALENDAR_CLIENT_SECRET`, `AUTH_GOOGLE_CALENDAR_CALLBACK_URL` and `AUTH_GOOGLE_CALENDAR_ENCRYPTION_KEY` alongside the existing `AUTH_WEB_ORIGIN`. The callback path is `/v1/integrations/google-calendar/callback`. The encryption key is 32 random bytes encoded as unpadded base64url. Keep credentials outside source control. Use a Calendar project separate from Google sign-in because token revocation can affect permissions granted to other clients in the same project. [Google OAuth revocation](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke).

Calendar consent is single-use and bound to an active almostflow web session and a browser cookie. The API encrypts refresh tokens with account and connection binding. The first sync imports a complete primary-calendar snapshot. Later pulls apply changed entries and cancellations. The calendar shows a separate read-only preview of imported records. Provider recurrence expansion into the internal day view and provider-owned writes are outside this slice.

## AF-055 native health providers

HealthKit and Health Connect use device-local permissions. almostflow records separate account and device consent for named read scopes. Application consent permits a future import workflow to request or check native access. HealthKit keeps read-grant status private, so an empty result cannot confirm or rule out access. Health Connect requires permission checks before use because the user can revoke access at any time. [Apple HealthKit authorization](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data), [Android Health Connect access](https://developer.android.com/health-and-fitness/health-connect/get-started).

The readiness contract covers sleep, weight, and body-fat reads. Provider availability stays disabled by default. Physical-device authorization and data imports are scheduled with the native bridges. Manual health logging is available through existing account-scoped routes.

Local API fixtures can opt in with `HEALTH_APPLE_HEALTHKIT_FIXTURE=true` or `HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE=true`. The corresponding `_FIXTURE_STATE` setting can simulate unavailable providers or an Android permission denial. Fixture settings have no effect in production. The server uses the authenticated device record and a server-controlled platform field to evaluate eligibility.

`GET /v1/health/providers` reports availability, supported read scopes, and current app consent. `PUT /v1/health/providers/{provider}/consent` saves a versioned scope list for that account and device. An empty scope list revokes app consent. A stale version returns 409 and cannot reinstate a revoked scope.
