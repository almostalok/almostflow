import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { Pool } from "pg";
import {
  studioWriteSchema,
  screenKindSchema,
  screenUploadSchema,
  weeklyResetSchema,
} from "@almostflow/contracts/analytics";
import { planDateSchema } from "@almostflow/contracts/execution";
import {
  calendarDay,
  calendarWeek,
  shiftCalendarDay,
} from "@almostflow/contracts/planner";
import { AUTH_CONFIG } from "../auth/controller.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { authError, invalidRequest, type AuthConfig } from "../auth/policy.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { requireExpectedOwner, requireJson } from "../execution/controller.js";

function civilDate(value: unknown) {
  const parsed = planDateSchema.safeParse(value);
  if (!parsed.success) throw invalidRequest();
  return parsed.data;
}

@Controller("v1/insights")
export class PlannerInsightsController {
  private readonly auth: AuthenticatedRequests;
  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    store: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, store);
  }

  @Get("studio")
  @Header("Cache-Control", "no-store")
  async studio(
    @Req() request: IncomingMessage,
    @Query("scope") scope?: string,
  ) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const { rows } = await this.pool.query(
      `SELECT id,version,payload FROM "StudioEntry" WHERE "userId"=$1 AND (NOT $2::boolean OR payload->>'kind' IN ('mission','reminder')) ORDER BY id`,
      [user.id, scope === "reminders"],
    );
    return { data: rows };
  }

  @Put("studio")
  @Header("Cache-Control", "no-store")
  async writeStudio(@Req() request: IncomingMessage, @Body() body: unknown) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = studioWriteSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, version, payload } = input.data;
    const key = [user.id, id];
    const result = !payload
      ? await this.pool.query(
          'DELETE FROM "StudioEntry" WHERE "userId"=$1 AND id=$2 AND version=$3',
          [...key, version],
        )
      : version === 0
        ? await this.pool.query(
            'INSERT INTO "StudioEntry" ("userId",id,payload) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id,version,payload',
            [...key, JSON.stringify(payload)],
          )
        : await this.pool.query(
            'UPDATE "StudioEntry" SET payload=$4, version=version+1 WHERE "userId"=$1 AND id=$2 AND version=$3 AND payload->>\'kind\'=$5 RETURNING id,version,payload',
            [...key, version, JSON.stringify(payload), payload.kind],
          );
    if (!result.rowCount)
      throw authError(409, "VERSION_CONFLICT", "Refresh before saving.");
    return { data: result.rows[0] ?? null };
  }

  @Get("screen-time")
  @Header("Cache-Control", "no-store")
  async usage(
    @Req() request: IncomingMessage,
    @Query("from") start: unknown,
    @Query("to") stop: unknown,
  ) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const from = civilDate(start),
      to = civilDate(stop);
    const span = Date.parse(to) - Date.parse(from);
    if (span < 0 || span > 30 * 86_400_000) throw invalidRequest();
    const { rows } = await this.pool.query(
      `SELECT "deviceId", "kind", to_char("day", 'YYYY-MM-DD') AS day, "capturedAt", "apps"
       FROM "ScreenUsageDay" WHERE "userId" = $1 AND "day" BETWEEN $2 AND $3 ORDER BY "day", "deviceId"`,
      [user.id, from, to],
    );
    return { data: rows };
  }

  @Put("screen-time")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  async reportUsage(@Req() request: IncomingMessage, @Body() body: unknown) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = screenUploadSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { day, kind, deviceId, capturedAt, apps } = input.data;
    const now = new Date();
    if (
      Date.parse(capturedAt) > +now + 300000 ||
      day > calendarDay(now, user.timezone ?? "UTC")
    )
      throw invalidRequest();
    await this.pool.query(
      `INSERT INTO "ScreenUsageDay" ("userId", "deviceId", "kind", "day", "capturedAt", "apps")
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT ("userId", "kind", "deviceId", "day") DO UPDATE SET "capturedAt" = EXCLUDED."capturedAt", "apps" = EXCLUDED."apps"
       WHERE "ScreenUsageDay"."capturedAt" < EXCLUDED."capturedAt"`,
      [user.id, deviceId, kind, day, capturedAt, JSON.stringify(apps)],
    );
  }

  @Delete("screen-time/:kind")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  async eraseUsage(
    @Req() request: IncomingMessage,
    @Param("kind") kind: string,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const value = screenKindSchema.safeParse(kind);
    if (!value.success) throw invalidRequest();
    await this.pool.query(
      'DELETE FROM "ScreenUsageDay" WHERE "userId" = $1 AND "kind" = $2',
      [user.id, value.data],
    );
  }

  @Get("weekly-reset/:week")
  @Header("Cache-Control", "no-store")
  async getReset(@Req() request: IncomingMessage, @Param("week") week: string) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const monday = calendarWeek(civilDate(week))[0];
    const { rows } = await this.pool.query(
      'SELECT "priority", "taskIds" FROM "WeeklyReset" WHERE "userId" = $1 AND "week" = $2',
      [user.id, monday],
    );
    return { data: rows[0] ?? null };
  }

  @Put("weekly-reset/:week")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  async saveReset(
    @Req() request: IncomingMessage,
    @Param("week") week: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const monday = calendarWeek(civilDate(week))[0];
    const next = shiftCalendarDay(monday, 7);
    const input = weeklyResetSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { priority, taskIds } = input.data;
    await transaction(this.pool, async (client) => {
      // Competing edits to the same review serialize before moving its tasks.
      await client.query(
        `INSERT INTO "WeeklyReset" ("userId", "week", "priority", "taskIds") VALUES ($1, $2, $3, $4)
          ON CONFLICT ("userId", "week") DO UPDATE SET "priority" = EXCLUDED."priority", "taskIds" = EXCLUDED."taskIds"`,
        [user.id, monday, priority, taskIds],
      );
      const live = await client.query(
        `SELECT "id" FROM "Task" WHERE "userId" = $1 AND "id" = ANY($2::uuid[]) AND "status" = 'OPEN' AND "deletedAt" IS NULL ORDER BY "id" FOR UPDATE`,
        [user.id, taskIds],
      );
      if (live.rowCount !== taskIds.length)
        throw authError(
          409,
          "TASK_CHANGED",
          "A task changed. Refresh the weekly reset.",
        );
      if (next >= calendarDay(new Date(), user.timezone ?? "UTC")) {
        await client.query(
          `UPDATE "Task" SET "plannedDay" = $3, "version" = "version" + 1, "updatedAt" = CURRENT_TIMESTAMP
            WHERE "userId" = $1 AND "id" = ANY($2::uuid[]) AND "plannedDay" IS DISTINCT FROM $3`,
          [user.id, taskIds, next],
        );
      }
    });
  }
}
