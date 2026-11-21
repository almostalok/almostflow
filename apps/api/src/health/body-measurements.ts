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
  bodyMeasurementCreateSchema,
  bodyMeasurementQuerySchema,
  bodyMeasurementUnits,
  type BodyMeasurementHistory,
  type BodyMeasurementRecord,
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

const DAY_MS = 86_400_000;
const columns = '"id", "kind", "value", "measuredAt", "version", "deletedAt"';
type MeasurementRow = Pick<BodyMeasurementRecord, "id" | "kind" | "version"> & {
  value: string;
  measuredAt: Date;
  deletedAt: Date | null;
};

function missing() {
  return authError(404, "NOT_FOUND", "Measurement not found.");
}

function record(row: MeasurementRow): BodyMeasurementRecord {
  return {
    id: row.id,
    kind: row.kind,
    unit: bodyMeasurementUnits[row.kind],
    value: Number(row.value),
    measuredAt: row.measuredAt.toISOString(),
    version: row.version,
  };
}

function milliunits(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
}

function rangeWindows(from: string, to: string, timezone: string) {
  const stop = Date.parse(to + "T00:00:00Z");
  const windows: ReturnType<typeof calendarDayWindows> = [];
  for (let day = Date.parse(from + "T00:00:00Z"); day <= stop; day += DAY_MS) {
    const localDate = new Date(day).toISOString().slice(0, 10);
    windows.push(...calendarDayWindows(localDate, timezone));
  }
  // A rollback near midnight can interleave UTC windows from different calendar dates.
  windows.sort((a, b) => a.fromAt.valueOf() - b.fromAt.valueOf());
  const merged: typeof windows = [];
  for (const window of windows) {
    const previous = merged.at(-1);
    if (!previous || previous.toAt < window.fromAt) merged.push(window);
    else if (previous.toAt < window.toAt) previous.toAt = window.toAt;
  }
  return merged;
}

@Controller("v1/health/body-measurements")
export class BodyMeasurementController {
  private readonly auth: AuthenticatedRequests;
  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async history(
    @Req() request: IncomingMessage,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: BodyMeasurementHistory }> {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const query = bodyMeasurementQuerySchema.safeParse(raw);
    if (!query.success) throw invalidRequest();
    const { kind, from, to } = query.data;
    const summary = { ...query.data, unit: bodyMeasurementUnits[kind] };
    const windows = rangeWindows(from, to, user.timezone ?? "UTC");
    if (!windows.length)
      return { data: { ...summary, items: [], change: null } };
    const { rows } = await this.pool.query<MeasurementRow>(
      `SELECT ${columns} FROM "BodyMeasurement"
       JOIN unnest($3::timestamptz[], $4::timestamptz[]) AS bounds(from_at, to_at)
         ON "measuredAt" >= bounds.from_at AND "measuredAt" < bounds.to_at
       WHERE "userId" = $1 AND "kind" = $2 AND "deletedAt" IS NULL
       ORDER BY "measuredAt", "id"`,
      [
        user.id,
        kind,
        windows.map(({ fromAt }) => fromAt),
        windows.map(({ toAt }) => toAt),
      ],
    );
    const first = rows[0];
    const last = rows.at(-1);
    const change =
      first && last && rows.length > 1
        ? (milliunits(last.value) - milliunits(first.value)) / 1000
        : null;
    return { data: { ...summary, items: rows.map(record), change } };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = bodyMeasurementCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, kind, value, measuredAt } = input.data;
    return transaction(this.pool, async (client) => {
      const key = [user.id, id];
      const created = await client.query<MeasurementRow>(
        `INSERT INTO "BodyMeasurement" ("userId", "id", "kind", "value", "measuredAt")
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING ${columns}`,
        [...key, kind, value, measuredAt],
      );
      if (created.rows[0]) return { data: record(created.rows[0]) };
      const { rows } = await client.query<MeasurementRow>(
        `SELECT ${columns} FROM "BodyMeasurement" WHERE "userId" = $1 AND "id" = $2`,
        key,
      );
      const existing = rows[0];
      if (!existing || existing.deletedAt) throw missing();
      if (
        existing.kind !== kind ||
        Number(existing.value) !== value ||
        existing.measuredAt.toISOString() !== measuredAt
      ) {
        throw authError(409, "CREATION_CONFLICT", "This ID is already in use.");
      }
      response.statusCode = 200;
      return { data: record(existing) };
    });
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<void> {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    if (!validSessionId(id)) throw missing();
    const version = readVersion(request);
    const key = [user.id, id];
    const removed = await this.pool.query(
      `UPDATE "BodyMeasurement" SET "deletedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
       WHERE "userId" = $1 AND "id" = $2 AND "version" = $3 AND "deletedAt" IS NULL
       RETURNING "id"`,
      [...key, version],
    );
    if (removed.rowCount) return;
    const { rows } = await this.pool.query<
      Pick<MeasurementRow, "version" | "deletedAt">
    >(
      'SELECT "version", "deletedAt" FROM "BodyMeasurement" WHERE "userId" = $1 AND "id" = $2',
      key,
    );
    const existing = rows[0];
    if (!existing) throw missing();
    if (existing.deletedAt) {
      if (BigInt(existing.version) === BigInt(version) + 1n) return;
      throw missing();
    }
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "Record was updated.",
        details: { currentVersion: existing.version },
      },
      409,
    );
  }
}
