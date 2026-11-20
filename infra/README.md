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
