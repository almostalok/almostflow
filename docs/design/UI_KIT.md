# Almostflow UI kit

## Web pilot for review

The approved Meadow web design uses a floating bottom dock, Instrument Serif and Inter, a low meadow horizon with misty hills and fine grain, yellow highlights and mint completion states. Today puts the schedule between planned progress and quick capture. Appearance and cropped profile thumbnails stay in the current browser by account. Speech capture requires an explicit start and review before saving. The desktop and Android clients retain their existing designs during review.

The previous planner references cover [Home](reference/planner-v2/home.png), [Habits](reference/planner-v2/habits.png), [To-do](reference/planner-v2/to-do.png), [Calendar](reference/planner-v2/calendar.png), [Goals](reference/planner-v2/goals.png), [Screen time](reference/planner-v2/screen-time.png), [Focus](reference/planner-v2/focus.png), [Water](reference/planner-v2/water.png), and [Weekly reset](reference/planner-v2/weekly-reset.png). The app uses shared design tokens and account data. Sample events and tasks belong to the visual fixture.

| Component                                      | Source                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Palette, vector icon strokes, clock glyphs     | [Design tokens](../../packages/design-tokens/src/index.ts)                                                    |
| Web and desktop theme, spacing and focus color | [Theme stylesheet](../../packages/design-tokens/src/theme.css)                                                |
| Web dock and quick capture                     | [Dock component](../../apps/web/app/workspace-dock.tsx)                                                       |
| Workspace search and navigation                | [Workspace menu](../../apps/web/app/workspace-menu.tsx)                                                       |
| Web module headers and skip links              | [Workspace header](../../apps/web/app/workspace-header.tsx)                                                   |
| Application icon                               | [Web vector](../../apps/web/app/icon.svg) and [native asset](../../apps/mobile/assets/almostflow-icon.png)    |
| Expanded planner                               | [Planner stylesheet](../../apps/web/app/planner.module.css)                                                   |
| Today and daily planning                       | [Today](../../apps/web/app/today/day.module.css) and [Plan tomorrow](../../apps/web/app/plan/plan.module.css) |
| Web hourly calendar                            | [Calendar stylesheet](../../apps/web/app/calendar/calendar.module.css)                                        |
| Android widgets and dock                       | [Native dashboard](../../apps/mobile/src/Dashboard.tsx)                                                       |

Inter 4.1 is bundled for web, Tauri, and Android under the [SIL Open Font License](../../packages/design-tokens/assets/Inter-OFL.txt). Web and Tauri use the WOFF2 asset. The Android app embeds the corresponding TrueType file in its native build.

## Welcome page

The [welcome page](../../apps/web/app/welcome.tsx) shares the planner’s landscape and uses Framer Motion for entrance effects, preview transitions and the [sample day](../../apps/web/app/walkthrough.tsx). Use fixtures for the preview and respect reduced motion.

Run `node tests/landing-browser.mjs` against the local web pilot to exercise navigation, image enlargement, the sample day and FAQ. The test uses Edge by default. Select `firefox` or `webkit` with `ALMOSTFLOW_VISUAL_ENGINE`.

## Welcome and setup

The landing page, sign-in, setup and Today share [Morning valley](../../apps/web/public/morning-valley.webp), an original generated landscape encoded as WebP. Keep the horizon low and align the tree near the left edge on phones. Reserve the open sky for the greeting. Use a single scene behind the form.

[Registration](screenshots/register-phone.png) · [Sign in](screenshots/sign-in-phone.png) · [Profile](screenshots/profile-phone.png) · [First plan](screenshots/starter-phone.png)

## Workspace surfaces

The [workspace stylesheet](../../apps/web/app/workspace.css) gives the bottom dock a separate grid row. Keep the current activity and week controls visible on short laptops. The [short laptop preview](screenshots/planner-home-short-desktop.png) uses a compact voice action. At widths up to 980 px, switch among Schedule, Tasks and Progress. Use the Classic hills appearance to restore the landscape.

[Today at 1276 px](screenshots/review-today.png) keeps the paper grain and gradients behind the content. Use translucent surfaces for groups, solid backgrounds for sticky table headers and clear outlines for keyboard focus. [Tasks at 734 px](screenshots/review-tasks.png) groups project, priority and estimate before the dates. The form adapts to the width of its panel. [Calendar at 1276 px](screenshots/review-calendar.png) highlights the selected day with the user's accent and uses a separate blue marker for the current time.

## Layout and interaction

Use [CardScroll](../../apps/web/app/card-scroll.tsx) for schedules and long lists. Start the agenda near the active item. Keep keyboard focus visible inside the scroll area. Show scroll controls only when items extend beyond it. Motion should respect reduced motion preferences and preserve text contrast.

- [Today](screenshots/planner-home-desktop.png) puts the selected task, time until the next booking and focus controls first. Keep open and completed tasks separate. Show publishing progress when available, the water log and the daily prompt.
- Merge timed habits and calendar items in the schedule. Use a live time marker for today. Selecting a different date changes the schedule. Keep task dates explicit in Quick add.
- The week strip opens a month picker. Expand Calendar for hourly scheduling, Habits for the weekly timetable and completion graphs, and Tasks for the full list. Restore focus to the trigger on collapse.
- Use the six-page floating navigation bar on all web widths. Wide displays show Today and Tomorrow together. On phones, open Plan tomorrow from Progress or workspace search. Keep workspace search available through Ctrl/Cmd+K. Include working tools in search and keep sample mail and unconfigured assistant actions out of the menu.
- Use semantic selects and checkboxes. Show a checkmark as well as color for selection. Preserve keyboard actions, visible focus, forced colors, and reduced motion. Use the [styled dropdown](screenshots/duration-picker.png) where supported and system pickers elsewhere.
- Quick capture saves tasks and notes through the authenticated API. Retain drafts after failures. The task outbox supports offline replay. Plan tomorrow compares estimates against calendar availability before approval.
- Goals can link across adjacent periods. Insights separates Laptop and Phone usage and provides a weekly reset with task carry-forward. Focus mode hides the navigation during the active session.
- Browser sign-in uses the web palette and dashboard controls. Keep native task outbox and session behavior intact.
- Keep navigation outside the workspace scroll area. Expanded views use a six-item dock. Allow scrolling to the last control on phones, landscape windows and zoomed pages.
- [Profile setup](screenshots/setup.png) combines the display name and time zone. Use a searchable city list with local times and keyboard selection. Returning email sign-ins go to Today. The [workspace menu](screenshots/workspace-menu.png) keeps quick capture accessible on phones.
- On the [second step](screenshots/starter.png), offer an optional first task or daily habit. Suggest tomorrow from 19:00 in the account time zone and let the user change it. Habit suggestions fill editable fields. Save a real record only when the user confirms. Skipping opens Today, and existing account settings remain available separately. The first-task prompt and editable suggestions draw on [Todoist’s getting-started guide](https://www.todoist.com/help/todoist/get-started/get-started-with-todoist-OgNNJR) and [Notion’s first-page guide](https://www.notion.com/help/create-your-first-page).

Verify the live dashboard at desktop and phone widths. Exercise the dock, capture, focus, and widget controls with a fixture account. Record the exact build and target device when running the Android install and offline replay checks.

## Reference comparison

Run `node tests/visual-today.mjs` from the repository root against the running web pilot. The check uses Edge by default and captures nine screens at 1586 × 992. It checks the workday layout, short windows, scroll access to the last action, independent expansion, focus duration selection where supported, and keyboard focus return. Set `ALMOSTFLOW_VISUAL_OUTPUT` to save the captures. Use `ALMOSTFLOW_VISUAL_BROWSER` for another Chromium channel, `ALMOSTFLOW_VISUAL_EXECUTABLE` for an installed Chromium binary such as Opera GX, or `ALMOSTFLOW_VISUAL_ENGINE` for Firefox or WebKit.

Run `node tests/workspace-browser.mjs` for live navigation, overflow and accessibility checks and `node tests/creator-browser.mjs` for the publishing, focus and planning workflows. Use local fixture accounts. The native Android display requires its own device capture.
