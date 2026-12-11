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

## AF-012 password and sessions

Registration and login accept the shared contracts for email, password and device. Registration returns 201, sign-in and refresh return 200, logout and deletion of an owned session return 204. Read the caller's account at `/v1/me` and session summaries at `/v1/auth/sessions`. Revoke one session with `DELETE /v1/auth/sessions/{id}`.

A sign-in or refresh response contains `data.user`. Native responses also include `data.accessToken` and `data.refreshToken`. Native clients use bearer access credentials and send the refresh credential in a JSON request. Browser sessions use HttpOnly, SameSite=Strict cookies and an explicit origin check on writes.

Access credentials expire after 15 minutes. Refresh rotation preserves the session's absolute 30-day expiry. Reusing a consumed refresh credential revokes the session. Authenticated requests check current session state. Invalid credentials return a generic 401. A request to revoke another account's session returns 404.

## AF-013 Google web sign-in setup

In Google Cloud, register the API callback as an authorized redirect URI on a Web application OAuth client. Enable the OpenID Connect identity scopes used for sign-in and configure test accounts in the consent screen when applicable. Keep the client secret in the API environment.

| API setting                    | Development example                             |
| ------------------------------ | ----------------------------------------------- |
| `AUTH_GOOGLE_CLIENT_ID`        | OAuth web client ID from Google Cloud           |
| `AUTH_GOOGLE_CLIENT_SECRET`    | OAuth web client secret from Google Cloud       |
| `AUTH_GOOGLE_WEB_CALLBACK_URL` | `http://127.0.0.1:3001/v1/auth/google/callback` |
| `AUTH_GOOGLE_WEB_RETURN_URL`   | `http://127.0.0.1:3000/signin`                  |
| `AUTH_WEB_ORIGIN`              | `http://127.0.0.1:3000`                         |

The callback URI must match the registered value exactly. In production, configure HTTPS for both URLs. Browser requests include credentials when calling `POST /v1/auth/google/start`, then use the returned `data.authorizationUrl` for top-level navigation. The callback sets the ordinary web session cookies and returns the browser to the configured page. The browser receives a generic failure marker on denial or callback failure.

For live acceptance, verify a new account, repeat sign-in with the same Google account, a denied request, and an email collision with an existing password account. Separate simulated test results from this provider acceptance.

## Profile setup

An authenticated `GET /v1/me` returns the saved display name, time zone and onboarding completion timestamp. `PATCH /v1/me` accepts `{ "step": "name", "displayName": "…" }` to save the first step, then `{ "step": "timezone", "timezone": "Asia/Kolkata" }` to finish. The API validates the time zone against the runtime's named time zones and retains the original completion timestamp if the final step is retried.

## Native Google sign-in

The Google project registers the same HTTPS API callback used by web sign-in. Set `AUTH_GOOGLE_MOBILE_RETURN_URI=dev.almostflow.mobile://google-callback` for mobile and `AUTH_GOOGLE_DESKTOP_RETURN_URI=dev.almostflow.desktop://google-callback` for desktop. These switches are optional and require the existing Google web OAuth configuration.

The client opens the authorization URL in the system browser and validates the state in its app callback. The callback carries a short-lived app code. The app redeems it over HTTPS using the original PKCE verifier. The API creates a device session after successful redemption.

Enable the mobile Google button at build time with `EXPO_PUBLIC_ALMOSTFLOW_GOOGLE_SIGN_IN=true` once the API is configured. Use a development or release build with the app scheme registered. Enable the desktop Google button at build time with `ALMOSTFLOW_DESKTOP_GOOGLE_SIGN_IN=true`. macOS callback testing requires an installed app bundle that registers the scheme. Live acceptance requires a Google Cloud test client and configured test users.

## AF-021 tasks and projects

Use authenticated `GET` and `POST` on `/v1/tasks` and `/v1/projects`. Supply a client-generated UUID on create. Retry an uncertain create with the same UUID and unchanged input. Each collection returns `{ items, nextCursor }` in `data` and supports `limit` and `cursor`.

Read, edit, or delete a single record at `/v1/{tasks,projects}/{id}`. Edits and deletion include the quoted decimal version in `If-Match`. A stale version returns 409. Missing, deleted and other-account records return 404. Project deletion requires moving or deleting every linked task first.

Tasks begin `OPEN`. Set priority to `LOW`, `NORMAL`, or `HIGH`. `POST /v1/tasks/{id}/complete` returns the completed task and does not change the original completion time or increment the version on retries. Web task and project editing is online in this slice. The offline mutation queue remains in AF-025.

`plannedDay` is an optional local calendar date. `dueAt` remains an independent deadline instant. `estimatedMinutes` accepts 1 to 1440 minutes or null. List tasks with `planned=YYYY-MM-DD` for a particular day or `planned=inbox` for open tasks without a planned date.

## AF-022 daily habits

`GET /v1/habits` lists active habits with the habit’s current local date and check-in status. Create a habit with `POST /v1/habits` and `{ "id": "<client UUID>", "name": "Read ten pages" }`. The habit keeps the account’s time zone at creation, with UTC as the default. Reuse the UUID with the same name to retry creation.

Send `{ "day": "YYYY-MM-DD" }` to `PUT /v1/habits/{id}/check-in` using the date returned by the list. The first request for that date records a check-in, and retries return the existing record. A stale date without a saved check-in returns 409 so a retry never creates a check-in for the following day. History is available at `GET /v1/habits/{id}/check-ins`. `DELETE /v1/habits/{id}` archives the habit and preserves history.

`GET /v1/habits/timetable?from=YYYY-MM-DD&to=YYYY-MM-DD` returns the current account's habits, their repeat days, times, and check-offs in a range of up to 31 days. Supply `schedule: { "time": "06:30", "weekdays": [1, 2, 3, 4, 5] }` when creating a habit or send the schedule object to `PUT /v1/habits/{id}/schedule`. Monday is 1. `PUT /v1/habits/{id}/completions/{day}` accepts `{ "completed": true }` or `false`. Future dates cannot be checked off.

## AF-023 focus sessions

`GET /v1/focus-sessions` returns the active timer and recent sessions for the signed-in account. Start with `POST /v1/focus-sessions` and a client-generated `id`. Include `taskId` to link an owned task, or omit it for an unlinked timer. Each account can have one active timer. Retrying the same start returns the original session.

`POST /v1/focus-sessions/{id}/stop` records the end time and returns the finished session. Retrying stop keeps the original end time and duration. The web timer restores the server’s start time after a reload.

Set `targetMinutes` when starting a timed session. `PUT /v1/focus-sessions/{id}/pause` accepts `{ "paused": true }` or `false`. Pauses persist across reloads and the reported duration excludes paused time.

## Planner insights

`PUT /v1/insights/screen-time` accepts a device's daily report as `{ deviceId, kind, day, capturedAt, apps }`. Use a stable device UUID and a kind of `LAPTOP` or `PHONE`. Each app entry contains its name and usage seconds. The latest report wins for that device and date. `GET /v1/insights/screen-time?from=YYYY-MM-DD&to=YYYY-MM-DD` reads a range of up to 31 days. `DELETE /v1/insights/screen-time/{kind}` erases the account’s reports for a device kind.

`GET /v1/insights/weekly-reset/{week}` returns the saved priority and selected tasks for the week starting Monday. `PUT` accepts `{ priority, taskIds }`. Saving places selected open tasks on the following Monday if that date is today or in the future. Their deadlines stay intact.

Goals accept a `horizon` of `WEEKLY`, `MONTHLY`, or `YEARLY`. Set `parentGoalId` to link a weekly goal to a monthly goal or a monthly goal to a yearly goal from the same account.

## AF-024 night-before plans

`GET /v1/daily-plans/{day}` returns the account’s plan for the ISO calendar date. An unsaved plan has version 0. `PUT /v1/daily-plans/{day}` saves an ordered list of owned task IDs and planned minutes against the current version. Stale drafts return 409.

`POST /v1/daily-plans/{day}/approve` approves a saved nonempty draft against its version and updates the planned date and estimate on its open tasks in the same transaction. Existing deadlines stay intact. Replaying the approval preserves the approval timestamp and task versions.

## AF-031 Today workspace

`GET /v1/home/today` returns the account's current ISO date and time zone, with UTC as the fallback. The response includes its saved plan or `null`, up to 50 tasks due on that local date, and up to 50 planned tasks for the date. A task can appear in both lists. Deleted tasks are excluded. `hasMoreDueTasks` indicates additional due records. The view supports the expected-account check.

## AF-032 internal calendar

Authenticated `GET /v1/events?day=YYYY-MM-DD` returns time blocks overlapping that local date in the account's time zone. UTC is the fallback. The schedule orders blocks by start, end, and ID. Each block has an independent interval and an optional linked task.

`weekOf=YYYY-MM-DD` returns the local Monday-to-Sunday week and `monthOf=YYYY-MM-DD` returns the local calendar month. Each response includes `startDay`, `timezone` and a `days` array of day records. Events that cross midnight appear in each day they overlap. Events use a `source` of `WORK` or `PERSONAL` and a `kind` of `BLOCK`, `MEETING` or `APPOINTMENT`. Creates default to `PERSONAL` and `BLOCK`.

`PUT /v1/events/{id}/completion` accepts `{ "completed": true }` or `false` with `occurrenceDay` required for recurring events. Writes are idempotent. Check-offs leave linked tasks independent. `GET /v1/events/agenda-history?period=week&day=YYYY-MM-DD` returns daily counts for the selected week. Use `period=month` for the selected month.

`POST /v1/events` accepts a client-generated ID, title, start, end, and optional task ID. A new block returns 201 and an exact create replay returns 200. `GET /v1/events/{id}` retrieves an owned block. Pass the quoted block version in `If-Match` with `PATCH` or `DELETE`. Moving or deleting a block leaves the linked task's state and completion unchanged.

The web form uses account-local time. It rejects times skipped during a clock change and uses the earlier occurrence when a newly entered wall time repeats.

## AF-033 recurring time blocks

Creating a block can include `repeat: { frequency: "DAILY" | "WEEKLY", until: "YYYY-MM-DD" | null }`. The series keeps the account's time zone from creation and repeats at the anchor's local start time. `until` includes that date in the series time zone. Each occurrence preserves elapsed duration up to 24 hours. A skipped wall time omits that occurrence. A repeated wall time picks the earlier instant for generated occurrences.

The calendar includes each occurrence's original date in `recurrence.day`. Use that date and the occurrence version with `PATCH` or `DELETE /v1/events/{id}/occurrences/{day}`. Moving a date leaves its original key unchanged. Deleting the entire series uses `DELETE /v1/events/{id}` with `recurrence.seriesVersion`.

## AF-041 goals and milestones

`GET /v1/goals` and `GET /v1/goals/{id}/milestones` return paginated records. Create with a client-generated UUID. Use the quoted decimal version in `If-Match` for updates and deletion. Goal records include total and completed milestone counts. Milestones follow their saved creation order.

`POST /v1/goals/{id}/complete` and `POST /v1/goals/{id}/milestones/{milestoneId}/complete` mark their own record complete. An exact retry retains the original completion time. A supplied stale version from a different edit returns 409.

## AF-042 linked goal progress

`GET /v1/goals/{id}/links` returns the goal's links and derived `taskCount` and `completedTaskCount`. A task contributes once even when linked directly and through a project. Deleted records contribute zero. Their links remain available for removal.

`POST /v1/goals/{id}/links` accepts a client-generated `id`, a `kind` of `TASK` or `PROJECT`, and the owned `recordId`. `DELETE /v1/goals/{id}/links/{linkId}` takes the quoted link version. Removing a link retains its source task or project.

## AF-043 execution analytics

`GET /v1/analytics/daily`, `/weekly`, and `/monthly` accept an optional `day` and use the selected account's time zone. Reports include the inclusive period, daily rows, and totals. Weeks start Monday. Tasks, completed focus sessions, goals, and milestones count on their local completion date. Habit check-ins and approved plans count on their stored date.

`POST /v1/analytics/rebuild` accepts `{ period, day }` and replaces the selected period's day snapshots transactionally. Reports read current source records. `rebuiltAt` is the oldest rebuild timestamp across the covered snapshots and stays null until each covered date has a snapshot in the viewing time zone.

## AF-051 workout logging

`GET /v1/workouts/sessions` returns paginated workout sessions in reverse start order, with exercise sets in saved order. Start a workout using a client-generated ID and an explicit start timestamp. Add a set at `POST /v1/workouts/sessions/{id}/sets` with its own stable ID and at least one positive repetition, load, or duration measurement. Loads use kilograms and durations use seconds.

`POST /v1/workouts/sessions/{id}/finish` records an end timestamp after the start and closes the workout to new sets. Retrying the same start, set, or finish uses the same payload.

## AF-052 nutrition logging

Foods use `GET` and `POST /v1/nutrition/foods` and versioned `PATCH /v1/nutrition/foods/{id}`. Each food has a serving description and per-serving energy, protein, carbohydrates, fat, and fiber. Energy uses kilocalories and macros use grams.

`GET /v1/nutrition/meals?day=YYYY-MM-DD` returns the day's portions and totals. `POST /v1/nutrition/meals` logs an owned food ID, meal type and decimal serving count with a client-generated entry ID. A logged portion keeps a snapshot of the food name, serving description and nutrients. Food edits apply to future portions. Removing a portion uses its quoted version with `DELETE /v1/nutrition/meals/{id}`.

## AF-053 water and sleep logs

`GET /v1/health/water?day=YYYY-MM-DD` returns water entries attributed by their logged time and the total milliliters on that account-local date. `GET /v1/health/sleep?day=YYYY-MM-DD` returns sleep entries attributed by wake time and their total elapsed seconds. UTC is the default time zone.

Use a client-generated UUID and an explicit timestamp to log water. Sleep uses explicit start and wake instants and keeps both source timestamps. Delete a log entry with its quoted version. Exact retries preserve the existing entry or removal.

## AF-054 body measurements

`GET /v1/health/body-measurements` takes `kind`, `from`, and `to` and returns the ordered measurements across up to 93 account-local dates. It includes the canonical unit and the difference between the last and first values when at least two records exist.

`POST /v1/health/body-measurements` takes a client-generated UUID, the measurement kind, value, and measured instant. Weight uses kilograms, waist uses centimeters, and body fat uses a percentage. Delete a measurement with its quoted version.

## AF-061 notes

`GET /v1/notes` pages through note summaries. `GET /v1/notes/{id}` returns the current title, body and version. Creating a note uses a client-generated ID. Updating or deleting a note requires its quoted version in `If-Match`. A stale save returns 409, and the web editor keeps the unsaved text available.

`GET /v1/notes/{id}/versions` returns immutable revisions, with the most recent first. Restore an earlier revision with `POST /v1/notes/{id}/versions/{version}/restore` and the current version in `If-Match`. Restoring saves a new revision with a reference to its source.

## AF-063 note attachments

List metadata with GET on `/v1/notes/{noteId}/attachments`. Upload with PUT on `/v1/notes/{noteId}/attachments/{attachmentId}` using a client-generated UUID, the raw file body, the file media type as `Content-Type`, and the URI-encoded filename in `X-File-Name`. PNG, JPEG, and PDF files are limited to 5 MiB each and 20 active attachments per note. An exact upload retry returns the existing metadata.

GET on the item route returns file bytes as a private download. DELETE on the item route removes the attachment without editing the note body or its revisions. The attachment route requires an authenticated owner and a current note.

Loopback development and integration tests use a private PostgreSQL fixture. Production attachment storage requires a deployed object store and remains unavailable with the fixture configuration.

## AF-064 note search

GET `/v1/notes/search` accepts `q` and an optional `limit` from 1 through 50. The default limit is 25. The authenticated account can search current note titles and bodies with case-insensitive terms. Title matches rank ahead of body-only matches. The response includes ordered note summaries and `hasMore`. Edits and restored revisions update search results immediately. Deleted notes are excluded.

## AF-071 Copilot conversations

GET `/v1/copilot/conversations` lists private conversation summaries by most recent activity. POST accepts a client-generated `id` and a `title`. GET on the conversation item includes ordered turns and `providerAvailable`. POST to the item's `/turns` route accepts a client-generated `id` and a `prompt`. A successful turn contains the prompt and reply. Replaying the same ID and content returns the saved result.

Loopback development and tests use a deterministic reply fixture. A provider failure returns 503 and leaves the attempted turn unsaved so the client can retry with the same ID. Saved conversations remain readable when a provider is unavailable.

## AF-072 daily plan proposals

GET `/v1/copilot/proposals` lists private saved proposals. POST accepts a client-generated `id`, ISO `day`, and a `budgetMinutes` value from 15 through 720. GET on `/v1/copilot/proposals/{id}` retrieves the original proposal and its ordered allocations.

A proposal records the account time zone, the current plan version, and the versions of the open tasks selected for the preview. The selection prioritizes work due by the selected local date, then work without a due date, then future work. Each allocation uses up to 30 minutes. The proposal can be reviewed after its 24-hour approval window expires.

## AF-073 proposal approvals

POST to `/v1/copilot/proposals/{id}/approve` records the owner's explicit approval for that proposal. POST to the same proposal's `/apply` route creates or replaces its target daily plan draft. The server checks proposal expiry, approval, the stored plan version, and the versions and open status of proposed tasks before applying. Existing manually approved plans stay locked.

Applying a proposal returns the saved receipt and resulting draft. Repeating application returns the original receipt, including after expiry. The owner can open the draft in the daily planner to review and approve it as their daily plan.

## AF-074 proposal activity

GET `/v1/copilot/proposals/{id}/audit` provides the owner's activity history in reverse chronological order. Entries include the action, outcome, time, and a safe rejection code when applicable. Repeating a successful request returns the original result without creating another success event. The first rejection for each action and reason remains visible with the proposal.

## AF-081 Gmail sample mailbox

GET `/v1/communications/gmail` returns availability, current consent, and imported sample thread metadata. PUT on its `/consent` route accepts the current `version` with `scope` set to `THREAD_METADATA` to connect or `null` to revoke. POST to `/refresh` uses active consent to refresh the bounded sample mailbox.

Set `GMAIL_METADATA_FIXTURE=ON` in loopback development or test environments to enable the preview. Revocation removes imported metadata and can be performed even when the fixture is disabled. Production Gmail access remains gated pending live Google setup.

## AF-082 private email drafts

GET `/v1/communications/drafts` lists owned draft summaries, and GET on an item returns the body. POST accepts a client-generated `id`, up to 20 recipients, a single-line subject up to 200 characters, and plain-text body up to 16,000 characters. PATCH and DELETE on an item require a quoted `If-Match` version. Exact creation retries return the existing draft. A stale mutation returns a version conflict.

Drafts are saved in the workspace and remain available when the Gmail adapter is disabled.

## AF-083 follow-up reminders

GET and POST `/v1/communications/follow-ups` list and schedule reminders for owned drafts. Create with a client-generated ID, draft ID, and due instant. PATCH and DELETE on a reminder require a quoted `If-Match` version. PATCH can reschedule a reminder or set its status to `PENDING` or `DONE`.

The browser converts the account's local time to a stored UTC instant. Deleting a draft removes its reminders in the same transaction.

## AF-084 simulated email delivery

GET and PUT `/v1/communications/send/consent` manage separate, versioned consent for simulated delivery. Grant `SIMULATED_SEND` or revoke with a null scope. GET `/v1/communications/drafts/{id}/delivery` returns the current version's approval and receipt. POST to its `/approve` and `/send` routes with a quoted `If-Match` version. The server requires an owned, complete draft, active consent, and approval for that exact version.

The loopback-only fixture is enabled by `GMAIL_SEND_FIXTURE=ON`. `GMAIL_SEND_FIXTURE=FAIL` exercises a retryable rejection. A successful simulation records one receipt per draft version. Live sending remains disabled.
