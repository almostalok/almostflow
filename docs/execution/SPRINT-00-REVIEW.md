# Sprint 00 review

**Decision** — Local workspace checks passed. The sprint remains open awaiting runtime and CI evidence. Sprint 01 is queued.

## Accepted in this review

- Codex handed back the local services configuration, web/API/worker shells, and desktop/mobile shells. The integration review corrected package-manager discovery, Expo peer version alignment, and NestJS module format.
- The pinned dependencies installed using `pnpm install --frozen-lockfile`. The Rust dependency lockfile was generated.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm build` passed. Five app build tasks passed, including the Tauri frontend and Expo Android and iOS bundle exports.
- `pnpm test` passed both smoke tests against the built web and API apps.
- The official Docker Compose v5.6.0 validator accepted the configuration. Static checks also passed for loopback bindings, volume mounts, and health check definitions.

- A fresh source-only copy passed the frozen install, lint, format check, all five uncached type checks and builds, and both smoke tests.
- The CI workflow now checks Redis worker readiness and shutdown on Linux and builds the Tauri app on Windows and macOS. Hosted jobs remain unrun.

## Remaining exit evidence

| Check                        | Required environment or evidence                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| PostgreSQL and Redis runtime | Docker Engine and Compose v2, both healthy, SQL and Redis smoke commands                     |
| Worker runtime               | Worker readiness logged with the running Redis service and clean shutdown                    |
| Desktop runtime              | Windows C++ build tools with WebView2, and macOS for macOS verification                      |
| Mobile launch                | An Android emulator/device and an iOS simulator/device for the corresponding platform checks |
| Clean checkout and CI        | Versioned baseline and a CI runner with a recorded result                                    |

The Desktop repository has no configured remote. The workflow is present locally. The earlier approved product and design references also remain unavailable, and the identity contracts need to be settled before the next sprint's implementation.

## Next handoff when the gate clears

Sprint 01 starts with the account, session and device schema, versioned auth endpoints, Google OAuth callbacks, and session storage choices per platform. The reviewer needs evidence for ownership, refresh rotation and reuse detection, device revocation, native callback handling, and onboarding on supported clients. See the [sprint plan](SPRINTS.md).
