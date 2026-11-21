import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  healthDayQuerySchema,
  sleepCreateSchema,
  waterCreateSchema,
  type SleepDayRecord,
  type SleepRecord,
  type WaterDayRecord,
  type WaterRecord,
} from "@almostflow/contracts/health";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import {
  authError,
  invalidRequest,
  validSessionId,
  type AuthConfig,
} from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { calendarDayWindows } from "../execution/calendar-recurrence.js";
import {
  readVersion,
  requireExpectedOwner,
  requireJson,
} from "../execution/controller.js";

const layouts = {
  water: {
    table: "WaterLog",
    clock: "loggedAt",
    fields: '"milliliters", "loggedAt"',
  },
  sleep: {
    table: "SleepLog",
    clock: "endedAt",
    fields: '"startedAt", "endedAt"',
  },
} as const;

type LogKind = keyof typeof layouts;
type BaseRow = { id: string; version: string; deletedAt: Date | null };
type WaterRow = BaseRow & { milliliters: number; loggedAt: Date };
type SleepRow = BaseRow & { startedAt: Date; endedAt: Date };

function missing() {
  return authError(404, "NOT_FOUND", "Log entry not found.");
}
function waterRecord(row: WaterRow): WaterRecord {
  return {
    id: row.id,
    version: row.version,
    milliliters: row.milliliters,
    loggedAt: row.loggedAt.toISOString(),
  };
}
function sleepRecord(row: SleepRow): SleepRecord {
  return {
    id: row.id,
    version: row.version,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt.toISOString(),
    durationSeconds: Math.floor(
      (row.endedAt.getTime() - row.startedAt.getTime()) / 1000,
    ),
  };
}

@Controller("v1/health")
export class HealthLogsController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async owner(
    request: IncomingMessage,
    mutation = false,
    json = mutation,
  ) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    if (json) requireJson(request);
    return user;
  }

  private async dayRows<Row extends BaseRow>(
    kind: LogKind,
    request: IncomingMessage,
    raw: Record<string, unknown>,
  ) {
    const owner = await this.owner(request);
    const input = healthDayQuerySchema.safeParse(raw);
    if (!input.success) throw invalidRequest();
    const { day } = input.data;
    const windows = calendarDayWindows(day, owner.timezone ?? "UTC");
    if (!windows.length) return { day, rows: [] as Row[] };
    const { table, clock, fields } = layouts[kind];
    const { rows } = await this.pool.query<Row>(
      `SELECT "id", "version", "deletedAt", ${fields}
       FROM "${table}"
       JOIN unnest($2::timestamptz[], $3::timestamptz[]) AS bounds(from_at, to_at)
         ON "${clock}" >= bounds.from_at AND "${clock}" < bounds.to_at
       WHERE "userId" = $1 AND "deletedAt" IS NULL
       ORDER BY "${clock}" DESC, "id" ASC`,
      [
        owner.id,
        windows.map(({ fromAt }) => fromAt),
        windows.map(({ toAt }) => toAt),
      ],
    );
    return { day, rows };
  }

  @Get("water")
  @Header("Cache-Control", "no-store")
  async water(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ): Promise<{ data: WaterDayRecord }> {
    const { day, rows } = await this.dayRows<WaterRow>("water", request, query);
    const items = rows.map(waterRecord);
    return {
      data: {
        day,
        items,
        totalMilliliters: items.reduce(
          (total, item) => total + item.milliliters,
          0,
        ),
      },
    };
  }

  @Get("sleep")
  @Header("Cache-Control", "no-store")
  async sleep(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ): Promise<{ data: SleepDayRecord }> {
    const { day, rows } = await this.dayRows<SleepRow>("sleep", request, query);
    const items = rows.map(sleepRecord);
    return {
      data: {
        day,
        items,
        totalSeconds: items.reduce(
          (total, item) => total + item.durationSeconds,
          0,
        ),
      },
    };
  }

  private async append<Row extends BaseRow>(
    kind: LogKind,
    owner: string,
    id: string,
    values: [string | number, string],
    response: ServerResponse,
    matches: (record: Row) => boolean,
  ): Promise<Row> {
    const { table, fields } = layouts[kind];
    const columns = '"id", "version", "deletedAt", ' + fields;
    const key = [owner, id];
    return transaction(this.pool, async (client) => {
      const created = await client.query<Row>(
        `INSERT INTO "${table}" ("userId", "id", ${fields})
         VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING ${columns}`,
        [...key, ...values],
      );
      if (created.rows[0]) return created.rows[0];
      const { rows } = await client.query<Row>(
        `SELECT ${columns} FROM "${table}" WHERE "userId"=$1 AND "id"=$2`,
        key,
      );
      const existing = rows[0];
      if (!existing || existing.deletedAt) throw missing();
      if (!matches(existing))
        throw authError(409, "CREATION_CONFLICT", "This ID is already in use.");
      response.statusCode = 200;
      return existing;
    });
  }

  @Post("water")
  @Header("Cache-Control", "no-store")
  async addWater(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    const input = waterCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, milliliters, loggedAt } = input.data;
    const row = await this.append<WaterRow>(
      "water",
      owner.id,
      id,
      [milliliters, loggedAt],
      response,
      (current) =>
        current.milliliters === milliliters &&
        current.loggedAt.toISOString() === loggedAt,
    );
    return { data: waterRecord(row) };
  }

  @Post("sleep")
  @Header("Cache-Control", "no-store")
  async addSleep(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    const input = sleepCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, startedAt, endedAt } = input.data;
    const row = await this.append<SleepRow>(
      "sleep",
      owner.id,
      id,
      [startedAt, endedAt],
      response,
      (current) =>
        current.startedAt.toISOString() === startedAt &&
        current.endedAt.toISOString() === endedAt,
    );
    return { data: sleepRecord(row) };
  }

  private async remove(
    kind: LogKind,
    request: IncomingMessage,
    id: string,
  ): Promise<void> {
    const owner = await this.owner(request, true, false);
    if (!validSessionId(id)) throw missing();
    const version = readVersion(request);
    const { table } = layouts[kind];
    await transaction(this.pool, async (client) => {
      const key = [owner.id, id];
      const { rows } = await client.query<
        Pick<BaseRow, "version" | "deletedAt">
      >(
        `SELECT "version", "deletedAt" FROM "${table}" WHERE "userId"=$1 AND "id"=$2 FOR UPDATE`,
        key,
      );
      const row = rows[0];
      if (!row) throw missing();
      if (row.deletedAt) {
        if (BigInt(row.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      if (row.version !== version) {
        throw new HttpException(
          {
            code: "VERSION_CONFLICT",
            message: "Record was updated.",
            details: { currentVersion: row.version },
          },
          409,
        );
      }
      await client.query(
        `UPDATE "${table}" SET "version"="version"+1, "deletedAt"=CURRENT_TIMESTAMP WHERE "userId"=$1 AND "id"=$2`,
        key,
      );
    });
  }

  @Delete("water/:id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  removeWater(@Req() request: IncomingMessage, @Param("id") id: string) {
    return this.remove("water", request, id);
  }

  @Delete("sleep/:id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  removeSleep(@Req() request: IncomingMessage, @Param("id") id: string) {
    return this.remove("sleep", request, id);
  }
}
