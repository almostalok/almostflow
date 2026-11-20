# almostflow.

Start with [AGENTS.md](AGENTS.md), the [sprint plan](docs/execution/SPRINTS.md), and [AF-000](docs/execution/TICKETS.md).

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
| API     | `pnpm --filter @almostflow/api dev`     | Health endpoint on port 3001 at `/health`           |
| Worker  | `pnpm --filter @almostflow/worker dev`  | Redis readiness, with no business jobs              |
| Desktop | `pnpm --filter @almostflow/desktop dev` | Tauri window on a machine with native prerequisites |
| Mobile  | `pnpm --filter @almostflow/mobile dev`  | Expo development server                             |

Use [local infrastructure](infra/README.md) for PostgreSQL and Redis. The workspace build compiles the desktop frontend and exports the mobile bundles. Native verification also requires the Tauri platform toolchain or a supported Android/iOS device or simulator.
