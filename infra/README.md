# Local PostgreSQL and Redis

Run these commands from the repository root with a running Docker Engine or Docker Desktop and Docker Compose v2.

```sh
docker compose -f infra/compose.yaml config --quiet
docker compose -f infra/compose.yaml up -d --wait --wait-timeout 120
docker compose -f infra/compose.yaml ps
```

Both containers should report `healthy`. Use the following commands to run a database query and check Redis connectivity.

```sh
docker compose -f infra/compose.yaml exec -T postgres psql -U almostflow -d almostflow -v ON_ERROR_STOP=1 -c 'SELECT 1;'
docker compose -f infra/compose.yaml exec -T redis redis-cli ping
```

For host-side development, use `postgresql://almostflow:almostflow_local@127.0.0.1:5432/almostflow` and `redis://127.0.0.1:6379`. The sample password and unauthenticated Redis are for local development. Both published ports bind to IPv4 loopback. Use isolated settings and credentials for test, staging and production.

Set `ALMOSTFLOW_POSTGRES_PORT` or `ALMOSTFLOW_REDIS_PORT` in your shell before starting Compose if a default port is occupied. Set `ALMOSTFLOW_POSTGRES_PASSWORD` before the PostgreSQL data volume is initialized to use a different local password. An existing volume retains its configured password. Update the host connection strings to match your settings.

Use `docker compose -f infra/compose.yaml logs postgres redis` to inspect startup errors and `docker compose -f infra/compose.yaml down` to stop and remove the containers while preserving their named data volumes.

## Relational backup and restore drill

From a checkout with workspace dependencies installed, run:

```sh
node infra/verify-postgres-restore.mjs
```

Use PostgreSQL 17 server and client tools on PATH. If they are in a separate directory, set `ALMOSTFLOW_PG_BIN` to the directory containing `initdb`, `pg_ctl`, `psql`, `pg_dump`, and `pg_restore`. On Windows, the official portable binaries can be used without registering a service. [PostgreSQL Windows downloads](https://www.postgresql.org/download/windows/)

The drill starts a disposable PostgreSQL instance on loopback with a generated credential and an ephemeral port. It applies the repository migrations, inserts synthetic owner, task, project and note records, then backs up the fixture database in custom format. It restores the archive into a fresh database and verifies the migration history, fixture rows, cross-owner foreign key, and immutable note revision trigger. A successful drill prints the PostgreSQL version, migration count, archive size, and SHA-256, then removes the temporary instance and archive.

This verifies the local relational restore workflow. A staging release still requires a managed backup configuration and a staging restore drill covering the deployed environment, including its actual retention and recovery objectives.

## Staging API smoke

From the repository root, set `ALMOSTFLOW_SMOKE_ORIGIN` to the staging API HTTPS origin and inject `ALMOSTFLOW_SMOKE_TOKEN` from a short-lived fixture account session through your local secret mechanism. Use an isolated fixture account with representative tasks. Run:

```sh
node infra/verify-api-smoke.mjs
```

The script performs read-only checks on health, readiness, account, Tasks and Today. It reports 30 measured requests per route after five warmups and prints p95 timing without printing tokens or response bodies. It fails on redirects, unexpected status codes or response shapes. Treat the results as a smoke test. Staging load and recovery checks still require the actual release environment.
