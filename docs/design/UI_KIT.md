# Almostflow UI kit

## Web pilot for review

The [web theme](../../apps/web/app/workday.css) uses graphite surfaces, Inter for text and [JetBrains Mono](../../apps/web/public/jetbrains-mono-OFL.txt) for times, numbers and short labels. Use safety orange for actions and current selections, mint for completion, blue for meetings and lavender for appointments. The [new mark](../../apps/web/app/brand.tsx) and [wireframe terrain](../../apps/web/public/terrain.webp) are local assets. Keep the web design separate from desktop and Android during review. See the [working screens](screenshots).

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

The [welcome page](../../apps/web/app/welcome.tsx) uses Framer Motion for the sunrise, scroll-linked artwork, preview transitions, and the interactive [sample day](../../apps/web/app/walkthrough.tsx). The tour shows screenshots from test accounts. Keep the sample state independent of planner writes. Honor reduced motion for entrance effects, section navigation and transitions.

Run `node tests/landing-browser.mjs` against the local web pilot to exercise navigation, image enlargement, the sample day and FAQ. The test uses Edge by default. Select `firefox` or `webkit` with `ALMOSTFLOW_VISUAL_ENGINE`.

## Layout and interaction

- [Today](screenshots/planner-home-desktop.png) puts the selected task, time until the next booking and focus controls first. Keep open and completed tasks separate. Show publishing progress when available, the water log and the daily prompt.
- Merge timed habits and calendar items in the schedule. Use a live time marker for today. Selecting a different date changes the schedule. Keep task dates explicit in Quick add.
- The week strip opens a month picker. Expand Calendar for hourly scheduling, Habits for the weekly timetable and completion graphs, and Tasks for the full list. Restore focus to the trigger on collapse.
- Show a rail on wide displays and the five-item dock on narrow screens. Keep workspace search available through Ctrl/Cmd+K. Include working tools in search and keep sample mail and unconfigured assistant actions out of the menu.
- Use semantic selects and checkboxes. Show a checkmark as well as color for selection. Preserve keyboard actions, visible focus, forced colors, and reduced motion. Use the [styled dropdown](screenshots/duration-picker.png) where supported and system pickers elsewhere.
- Quick capture saves tasks and notes through the authenticated API. Retain drafts after failures. The task outbox supports offline replay. Plan tomorrow compares estimates against calendar availability before approval.
- Goals can link across adjacent periods. Insights separates Laptop and Phone usage and provides a weekly reset with task carry-forward. Focus mode hides the navigation during the active session.
- Browser sign-in uses the web palette and dashboard controls. Keep native task outbox and session behavior intact.
- Keep the rail and dock separate from the page scroll area. Longer content should scroll so the final control can clear the dock on phones, landscape windows, and zoomed pages.
- [Profile setup](screenshots/setup.png) combines the display name and time zone. Use a searchable city list with local times and keyboard selection. Returning email sign-ins go to Today. The [workspace menu](screenshots/workspace-menu.png) keeps quick capture accessible on phones.
- On the [second step](screenshots/starter.png), offer an optional first task or daily habit. Suggest tomorrow from 19:00 in the account time zone and let the user change it. Habit suggestions fill editable fields. Save a real record only when the user confirms. Skipping opens Today, and existing account settings remain available separately. The first-task prompt and editable suggestions draw on [Todoist’s getting-started guide](https://www.todoist.com/help/todoist/get-started/get-started-with-todoist-OgNNJR) and [Notion’s first-page guide](https://www.notion.com/help/create-your-first-page).

Verify the live dashboard at desktop and phone widths. Exercise the dock, capture, focus, and widget controls with a fixture account. Record the exact build and target device when running the Android install and offline replay checks.

## Reference comparison

Run `node tests/visual-today.mjs` from the repository root against the running web pilot. The check uses Edge by default and captures nine screens at 1586 × 992. It checks the workday layout, short windows, scroll access to the last action, independent expansion, focus duration selection where supported, and keyboard focus return. Set `ALMOSTFLOW_VISUAL_OUTPUT` to save the captures. Use `ALMOSTFLOW_VISUAL_BROWSER` for another Chromium channel, `ALMOSTFLOW_VISUAL_EXECUTABLE` for an installed Chromium binary such as Opera GX, or `ALMOSTFLOW_VISUAL_ENGINE` for Firefox or WebKit.

Run `node tests/workspace-browser.mjs` for live navigation, overflow and accessibility checks and `node tests/creator-browser.mjs` for the publishing, focus and planning workflows. Use local fixture accounts. The native Android display requires its own device capture.
