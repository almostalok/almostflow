# almostflow.

Start with [AGENTS.md](AGENTS.md), the [sprint plan](docs/execution/SPRINTS.md), and [AF-000](docs/execution/TICKETS.md).

## Web preview

These screenshots show the web app with sample tasks and events. The native clients keep their existing design during web review.

### Welcome

![Almostflow welcome page overlooking the morning valley](docs/design/screenshots/landing-desktop.png)

Use `/?preview=1` to revisit the landing page while signed in. The product tour uses example data. Selecting a priority or checking off an item in the example leaves your workspace unchanged.

[Phone preview](docs/design/screenshots/landing-phone.png)

### Home

![Today with a current task, focus timer, upcoming meetings, habits and publishing progress](docs/design/screenshots/planner-home-desktop.png)

The bottom dock keeps the six main views within reach. Today fits the window and long lists scroll inside their own panels. At 980 px and below, switch between Schedule, Tasks and Progress. Open Progress for water, weekly stats and personalization. Choose Classic hills to restore the original landscape. Pick a task on Today and choose how long to focus. Use Personalize to change the landscape, accent, local profile photo or optional panels. Automatic lighting uses this device’s clock. Open the weekly card to review missed tasks, focus, routines and publishing.

Voice capture is optional. Start listening only if you are comfortable using the browser’s speech service. Edit the transcript and save it, or type directly. Calendar suggestions use task estimates (30 minutes by default) and recheck availability before reserving time.

Home shows the next booking, overdue count and estimated work remaining for tasks with estimates. Long schedules and task lists scroll independently. Use the arrow controls or focus the list and press Page Up, Page Down, Home or End. Quick add on Today defaults to today. Choose Tomorrow or Inbox to send a task elsewhere. Press Ctrl+K or Cmd+K to search the workspace and capture a task or note.

[View the focus duration menu](docs/design/screenshots/duration-picker.png) · [View the phone layout](docs/design/screenshots/planner-home-mobile-web.png)

### First visit and workspace menu

Choose **Create your workspace** on the welcome screen. Confirm your display name and local time, then add one task or habit or skip straight to Today. Returning users can open this step again in **Account settings**. Use **Browse workspace** or Ctrl/Cmd+K to filter pages, capture a task or note, and customize the daily prompt from Today.

[Create an account](docs/design/screenshots/register.png) · [Sign in](docs/design/screenshots/sign-in.png) · [Profile setup](docs/design/screenshots/setup.png) · [First plan](docs/design/screenshots/starter.png) · [Workspace menu](docs/design/screenshots/workspace-menu.png) · [Phone menu](docs/design/screenshots/menu-phone.png)

### Plan tomorrow

![Tomorrow's priorities, estimated time and calendar bookings](docs/design/screenshots/plan.png)

### Creator Studio

![The 90-day mission, weekly publishing target, and separate versions of one idea](docs/design/screenshots/studio.png)

In the web pilot, use `/studio` to set a 90-day mission, plan multiple versions of one idea, reserve calendar time, and record publishing results manually. The suggested target is three posts per week. Edit the mission to change the target or the 21:00 evening prompt. The planning screen compares estimated minutes with calendar availability between 09:00 and 18:00 in the account time zone. Reopening a plan returns its open tasks to the inbox until reapproval.

Reminders require an open workspace and appear when the tab is visible. Browser settings can suppress chimes. Distraction breaks pause the focus timer until you resume. Pinned prompts and break countdowns are local to this browser. Automatic phone controls and native usage collection are outside this web pilot.

### Expanded Habits

![Almostflow weekly habit timetable with daily checkboxes and a completion graph](docs/design/screenshots/planner-habits-expanded.png)

### Expanded calendar

![Almostflow Calendar's hourly Week view with Work and Personal filters, a meeting, and an appointment](docs/design/screenshots/planner-calendar-expanded.png)

[View all planner screenshots](docs/design/screenshots)

## Workspace setup

Use Node.js 24 and Corepack. From the repository root, run `corepack enable pnpm` once to put the pinned package manager launcher on PATH. On Windows, you can keep the launcher local to the project using PowerShell:

```powershell
New-Item -ItemType Directory -Force .tooling | Out-Null
corepack.cmd enable pnpm --install-directory .tooling
$env:Path = "$(Join-Path (Get-Location) '.tooling');$env:Path"
```

Then run:

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm test
```

## Run the app shells

| App     | Command                                 | Result                                              |
| ------- | --------------------------------------- | --------------------------------------------------- |
| Web     | `pnpm --filter @almostflow/web dev`     | Web shell on port 3000                              |
| API     | `pnpm dev --filter=@almostflow/api`     | Health endpoint on port 3001 at `/health`           |
| Worker  | `pnpm --filter @almostflow/worker dev`  | Redis readiness, with no business jobs              |
| Desktop | `pnpm --filter @almostflow/desktop dev` | Tauri window on a machine with native prerequisites |
| Mobile  | `pnpm --filter @almostflow/mobile dev`  | Expo development server                             |

Use [local infrastructure](infra/README.md) for PostgreSQL and Redis. The workspace build compiles the desktop frontend and exports the mobile bundles. Native verification also requires the Tauri platform toolchain or a supported Android/iOS device or simulator.

### Identity API configuration

The API health endpoint can run without a database. To exercise authentication locally, start PostgreSQL and apply the identity migration:

```powershell
$env:DATABASE_URL = "postgresql://almostflow:almostflow_local@127.0.0.1:5432/almostflow"
pnpm --filter @almostflow/database exec prisma migrate deploy
pnpm dev --filter=@almostflow/api
```

Development web origins default to localhost and IPv4 loopback on port 3000. Set `AUTH_WEB_ORIGIN` to an exact origin for other environments. Set `AUTH_ACCESS_SECRET` to a stable, randomly generated value if local access tokens should survive API restarts. Production requires an explicit PostgreSQL connection string, an HTTPS web origin and a secret of at least 32 bytes. Serve the web application and API on the same site for cookie-backed authentication.

Run the identity integration tests with `IDENTITY_TEST_DATABASE_URL` pointing to a **disposable**, migrated PostgreSQL database on IPv4 loopback. Build the API before running `node --test tests/identity-api.integration.mjs`. The tests create fixture accounts.

The web app opens the landing page at `/`, sign-in and account settings at `/signin`, and the planner at `/today`. When developing locally, open it at `http://127.0.0.1:3000` with the API on port 3001. Production builds use a same-origin API by default. Set `NEXT_PUBLIC_ALMOSTFLOW_API_ORIGIN` at build time for a separate same-site API origin. Enable the Google button with `NEXT_PUBLIC_ALMOSTFLOW_GOOGLE_SIGN_IN=true` only after configuring the server OAuth client.

### Mobile identity

The Android emulator uses `http://10.0.2.2:3001` in development. The iOS simulator uses `http://127.0.0.1:3001`. Set `EXPO_PUBLIC_ALMOSTFLOW_API_ORIGIN` to a reachable HTTPS origin for physical devices and release builds. Build native apps with the Expo SecureStore plugin enabled. The access credential stays in memory and the refresh credential uses the platform secure store.

### Desktop identity

The Windows debug build and macOS debug build use the loopback API on port 3001. Set `ALMOSTFLOW_DESKTOP_API_URL` at build time to the HTTPS API origin for release builds. Password sign-in and onboarding use the native desktop API transport. The app stores its refresh credential in Windows Credential Manager or macOS Keychain and keeps the access credential in memory.
