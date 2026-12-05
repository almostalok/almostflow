# Almostflow UI kit

The [Home reference](reference/planner-home.png) and [Calendar reference](reference/planner-calendar.png) define the three-card planner. The live app uses shared design tokens and account data. Sample events and tasks from the previews belong to the visual fixture.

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

- Use a graphite card and subtle hairline around each region. Keep main call-to-action fills red and normal labels warm white. Show a visible focus outline and convey selection through a mark or text as well as color.
- Put the quote on the left and the account-local date and clock on the right. Use three separate cards in Agenda, Calendar, and To-do order. Stack the cards on narrow screens and Android. Expanding a card opens its full-screen view. Collapse restores the Home view.
- Keep the month visible on Home. Mark dates with meetings or appointments and show the selected date's event names and times. Date selection updates Agenda. To-do shows the account's current day.
- The expanded Calendar starts in Week with hourly columns. Day and Schedule offer other views. Use coral for meetings and amber for appointments, with labels for both.
- Keep the web dock visible on workspace routes. The More button and Ctrl/Cmd+K open the searchable module menu. The search accepts related terms such as “hydration” for Health logs. Retain links between related pages and provide a keyboard skip link in each module header.
- Quick capture saves a task or note through the authenticated API and holds the draft across module navigation and retryable failures. The dock, workspace menu, and native capture entrance honor the system motion preference.
- Record Agenda completion per occurrence. Show the weekly or monthly chart from Weekly review. Keep Plan tomorrow accessible beneath the cards. Habits, workouts and goals remain available through the workspace.
- A browser sign-in screen and an Android account screen use the same palette and control hierarchy as the dashboard. Keep native task outbox and session behavior intact.

Verify the live dashboard at desktop and phone widths. Exercise the dock, capture, focus, and widget controls with a fixture account. Record the exact build and target device when running the Android install and offline replay checks.

## Reference comparison

Run `node tests/visual-today.mjs` from the repository root against the running web pilot. The check uses Edge by default and renders the fixture at 1672 × 941. It verifies card ordering, responsive layout from 320 to 1672 pixels, independent expansion, and keyboard focus return. Set `ALMOSTFLOW_VISUAL_OUTPUT` to save Home and expanded-view captures. Set `ALMOSTFLOW_VISUAL_BROWSER` to use another installed Chromium channel.

The reference is a raster image. The layout check verifies geometry and interaction. The native Android display requires its own device capture.
