# Almostflow UI kit

The approved Today [reference image](reference/approved-today.png) is the visual source for the desktop and Android layouts. The image is a flattened mockup. App controls use editable code with real workspace data.

| Component                                      | Source                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| Palette, vector icon strokes, clock glyphs     | [Design tokens](../../packages/design-tokens/src/index.ts)            |
| Web and desktop theme, spacing and focus color | [Theme stylesheet](../../packages/design-tokens/src/theme.css)        |
| Web dock and quick capture                     | [Dock component](../../apps/web/app/workspace-dock.tsx)               |
| Web Today layout                               | [Dashboard stylesheet](../../apps/web/app/today/dashboard.module.css) |
| Android widgets and dock                       | [Native dashboard](../../apps/mobile/src/Dashboard.tsx)               |

Inter 4.1 is bundled for web, Tauri, and Android under the [SIL Open Font License](../../packages/design-tokens/assets/Inter-OFL.txt). Web and Tauri use the WOFF2 asset. The Android app embeds the corresponding TrueType file in its native build. Web and Android render the same vector icon paths and clock glyphs. The visible `09:41` glyph proportions were measured from the approved preview.

## Layout and interaction

- Use a graphite card and subtle hairline around each region. Keep main call-to-action fills red and normal labels warm white. Show a visible focus outline and convey selection through a mark or text as well as color.
- On wide screens, put priorities and the next focus action side by side. Put the month, habit history and quote in the next row and keep tomorrow's plan accessible. On narrow screens and Android, show the clock, priorities and task controls first.
- Keep the web dock visible on workspace routes. Retain links to related pages within each module. Quick capture saves a task or note through the authenticated API and keeps the draft available on a failed request.
- Show live dates, task state, habit check-ins and goal completion. The habit summary counts days with at least one displayed habit check-in. Dashboard choices are stored for the current account on its browser or installation.
- A browser sign-in screen and an Android account screen use the same palette and control hierarchy as the dashboard. Keep native task outbox and session behavior intact.

Verify the live dashboard at desktop and phone widths. Exercise the dock, capture, focus, and widget controls with a fixture account. Record the exact build and target device when running the Android install and offline replay checks.

## Reference comparison

Run `node tests/visual-today.mjs` from the repository root against the running web pilot. The check uses Edge by default and intercepts the visual fixture's API calls. It renders the sample time and data at 1120 × 1024, compares 12 desktop regions and four compact card heights against the source within 2 CSS pixels, and checks page overflow from 320 to 1440 pixels. Set `ALMOSTFLOW_VISUAL_OUTPUT` to save the desktop and narrow-web captures. Set `ALMOSTFLOW_VISUAL_BROWSER` to use another installed Chromium channel.

The reference is a raster image. The comparison measures layout bounds. Live text is rasterized by the browser or device using the bundled font. The native Android display requires its own device capture.
