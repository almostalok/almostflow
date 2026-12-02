# Sprint 09 — Cross-platform hardening

**Status** — Accepted for the tested runtime scope. Physical-device mobile offline replay and live Google sign-in remain unverified.

| Ticket | Deliverable                           | Review evidence                                                                                                           |
| ------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| AF-091 | Native launch                         | Build and open the packaged clients where supported. Record device and runtime evidence separately from build evidence.   |
| AF-092 | Task sync convergence                 | Verify replay, ordering, restart recovery, account isolation, and conflicts across the supported clients.                 |
| AF-093 | Accessibility and end-to-end journeys | Check keyboard access, narrow viewports, focus visibility, and account journeys. Record the platforms actually exercised. |

Live Google sign-in remains deferred at the owner's request. Record the unavailable device and provider checks explicitly.

## Web accessibility and task replay evidence

Microsoft Edge with a signed-in fixture account exercised Today, Tasks, Communications, Drafts, and Follow-ups at 320 CSS pixels. Each route had a main landmark and no horizontal overflow. Keyboard navigation exposed the Today skip link and moved focus to its main content. The draft message field showed its focus outline. axe returned zero violations for the checked WCAG A and AA tags on these five views.

The Tasks browser queued a create while offline, replayed it after reconnect, and showed exactly one task after reload. Six mobile model tests passed. They covered recovery from serialized state and local projections when the server rejects a create or completion. The Windows native smoke confirmed task replay after a process restart. Mobile offline task replay requires device runtime verification. The web production build and all 57 PostgreSQL integration and fixture checks passed against PostgreSQL 17 with 32 migrations.

## Native launch procedure

Dispatch the Windows native launch smoke workflow to build its isolated debug executable. Download the unsigned fixture artifact and run the Windows launch smoke on a machine with an interactive desktop and WebView2. The hosted UI probe is optional. Run 46044992086 built and uploaded the executable. Its hosted probe timed out waiting for WebView2. The same executable passed the local native window, fixture sign-in, restart, vault-backed session restore, task replay, and sign-out checks. [Windows build and artifact](https://github.com/almostalok/almostflow/actions/runs/46044992086)

This host has WebView2 and Rust but lacks the MSVC linker and Windows SDK for local native compilation. macOS and iOS runtime checks need a macOS host and a suitable iOS simulator or device. Android runtime verification needs an Android SDK and emulator or a configured device. Live Google sign-in remains deferred. The hosted foundation compile and mobile bundle export checks are recorded separately from runtime results. Hosted Apple and Android workflows provide a separate simulator or emulator launch path.

The hosted Apple workflow opened a packaged macOS window and booted an unsigned iOS app on its iPhone Simulator. The iOS screenshot contained the sign-in controls. [Apple launch run](https://github.com/almostalok/almostflow/actions/runs/46046430118)

## Android runtime verification

The Android build exposed a Gradle project name error caused by the trailing punctuation in the display name. The Expo config plugin now generates a valid Gradle root name while preserving the visible `almostflow.` label. The corrected standalone APK built. The first emulator run then exhausted the shared runner's disk after compilation. The workflow now uploads the APK and installs it on an independent emulator runner. [Android retry](https://github.com/almostalok/almostflow/actions/runs/46158052524)

The standalone APK installed and cold-launched `MainActivity` successfully. An Android System UI dialog covered the sign-in screen during the visual check. The follow-up probe dismisses that system dialog and still requires the app's own sign-in controls and foreground Activity. GitHub did not start the job and reported a payment or spending-limit issue. Rerun the job after Actions billing is restored. [APK and launch evidence](https://github.com/almostalok/almostflow/actions/runs/46159938175) [Blocked retry](https://github.com/almostalok/almostflow/actions/runs/46161052906)

The Foundation run passed for the APK build revision. [Foundation CI](https://github.com/almostalok/almostflow/actions/runs/46158052577)

The December 2 launch-only retry reused the previously built APK. Android cold-launched `MainActivity`, showed almostflow's sign-in controls in the foreground, and passed the visual smoke check on the hosted emulator. This verified the launch screen. Mobile offline replay evidence remains at the model-test level. [Passing Android launch run](https://github.com/almostalok/almostflow/actions/runs/46812080493)
