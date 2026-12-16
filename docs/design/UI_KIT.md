# Almostflow UI kit

## Web pilot for review

The [web palette and local fonts](../../apps/web/app/garden.css) override the shared defaults on the web only. Use Instrument Serif for editorial headings and Plus Jakarta Sans for controls, schedules and task text. Keep landscape artwork behind the landing page, sign-in, Today and Studio headers. Preserve the matrix clock and the existing brand mark. See the [current screenshots](screenshots) and [Creator Studio](../../apps/web/app/studio/page.tsx). Desktop and mobile styling stays separate pending approval.

The previous planner references cover [Home](reference/planner-v2/home.png), [Habits](reference/planner-v2/habits.png), [To-do](reference/planner-v2/to-do.png), [Calendar](reference/planner-v2/calendar.png), [Goals](reference/planner-v2/goals.png), [Screen time](reference/planner-v2/screen-time.png), [Focus](reference/planner-v2/focus.png), [Water](reference/planner-v2/water.png), and [Weekly reset](reference/planner-v2/weekly-reset.png). The app uses shared design tokens and account data. Sample events and tasks belong to the visual fixture.

| Component                                      | Source                                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Palette, vector icon strokes, clock glyphs     | [Design tokens](../../packages/design-tokens/src/index.ts)                                                 |
| Web and desktop theme, spacing and focus color | [Theme stylesheet](../../packages/design-tokens/src/theme.css)                                             |
| Web dock and quick capture                     | [Dock component](../../apps/web/app/workspace-dock.tsx)                                                    |
| Workspace search and navigation                | [Workspace menu](../../apps/web/app/workspace-menu.tsx)                                                    |
| Web module headers and skip links              | [Workspace header](../../apps/web/app/workspace-header.tsx)                                                |
| Application icon                               | [Web vector](../../apps/web/app/icon.svg) and [native asset](../../apps/mobile/assets/almostflow-icon.png) |
| Web Home and expanded planner                  | [Planner stylesheet](../../apps/web/app/planner.module.css)                                                |
| Web hourly calendar                            | [Calendar stylesheet](../../apps/web/app/calendar/calendar.module.css)                                     |
| Android widgets and dock                       | [Native dashboard](../../apps/mobile/src/Dashboard.tsx)                                                    |

Inter 4.1 is bundled for web, Tauri, and Android under the [SIL Open Font License](../../packages/design-tokens/assets/Inter-OFL.txt). Web and Tauri use the WOFF2 asset. The Android app embeds the corresponding TrueType file in its native build. Web and Android render the same vector icon paths and clock glyphs. The visible `09:41` glyph proportions were measured from the approved preview.

## Layout and interaction

- Use white cards with a subtle green border on warm paper. Use pine for text and primary controls, with lime for selected states. Show a visible focus outline and convey selection through a mark or text as well as color.
- Put the quote on the left and the account-local date and clock on the right. Use three separate cards in Habits, To-do, and Calendar order. Stack the cards on narrow screens and Android. Expanding a card opens its full-screen view. Collapse returns focus to the original control.
- Keep the month visible on Home. Mark dates with meetings or appointments and show the selected date's event names and times. Habits and To-do show the account's current day.
- The expanded Calendar starts in Week with hourly columns. Day and Schedule offer other views. Use green for meetings and amber for appointments, with labels for both.
- The dock contains Today, Calendar, Studio, Goals, and Insights. Browse workspace in Insights and Ctrl/Cmd+K open the searchable module menu. The search accepts related terms such as “hydration” for Health logs. Retain related links and keyboard skip links.
- Quick capture saves a task or note through the authenticated API and holds the draft across module navigation and retryable failures. The dock, workspace menu, and native capture entrance honor the system motion preference.
- Habits has a weekly timetable, one checkbox per scheduled day, and weekly and monthly completion views. Keep Plan tomorrow inside To-do and put Focus and Water below the three Home cards.
- Goals can link across adjacent periods. Insights separates Laptop and Phone usage and provides a weekly reset with task carry-forward. Focus mode hides the navigation during the active session.
- Browser sign-in uses the web palette and dashboard controls. Keep native task outbox and session behavior intact.
- Keep the dock outside the scroll area on workspace routes and expanded cards. Use the compact dashboard spacing when desktop height is limited. Longer content should scroll so the final control can clear the dock on phones, landscape windows, and zoomed pages.
- After display name and time zone, offer an optional first task or daily habit. Habit suggestions fill editable fields. Save a real record only when the user confirms. Skipping opens Today, and existing account settings remain available separately. The first-task prompt and editable suggestions draw on [Todoist’s getting-started guide](https://www.todoist.com/help/todoist/get-started/get-started-with-todoist-OgNNJR) and [Notion’s first-page guide](https://www.notion.com/help/create-your-first-page).

Verify the live dashboard at desktop and phone widths. Exercise the dock, capture, focus, and widget controls with a fixture account. Record the exact build and target device when running the Android install and offline replay checks.

## Reference comparison

Run `node tests/visual-today.mjs` from the repository root against the running web pilot. The check uses Edge by default and captures nine screens at 1586 × 992. It verifies the Home reference geometry, short desktop fit, scroll access to the last action, independent expansion, and keyboard focus return. Set `ALMOSTFLOW_VISUAL_OUTPUT` to save the captures. Use `ALMOSTFLOW_VISUAL_BROWSER` for another Chromium channel, `ALMOSTFLOW_VISUAL_EXECUTABLE` for an installed Chromium binary such as Opera GX, or `ALMOSTFLOW_VISUAL_ENGINE` for Firefox or WebKit.

The reference is a raster image. The layout check verifies geometry and interaction. The native Android display requires its own device capture.
