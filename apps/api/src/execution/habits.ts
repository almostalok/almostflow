import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import {
  dailyHabitCheckInSchema,
  dailyHabitCreateSchema,
  habitCompletionSchema,
  habitScheduleSchema,
  planDateSchema,
  type HabitTimetable,
} from "@almostflow/contracts/execution";
import type { IncomingMessage } from "node:http";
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
import { requireExpectedOwner, requireJson } from "./controller.js";

const missing = () => authError(404, "NOT_FOUND", "Habit not found.");
const localDay = '(CURRENT_TIMESTAMP AT TIME ZONE h."timezone")::date';

@Controller("v1/habits")
export class HabitController {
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
  async list(@Req() request: IncomingMessage) {
    const { user } = await this.auth.authenticated(request);
    const { rows } = await this.pool.query(
      `SELECT h."id", h."name", h."timezone", to_char(${localDay}, 'YYYY-MM-DD') AS "today",
              c."checkedAt" IS NOT NULL AS "checkedToday"
       FROM "DailyHabit" h
       LEFT JOIN "HabitCheckIn" c
         ON c."userId" = h."userId" AND c."habitId" = h."id" AND c."day" = ${localDay}
       WHERE h."userId" = $1 AND h."archivedAt" IS NULL
       ORDER BY h."createdAt", h."id"`,
      [user.id],
    );
    return { data: rows };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(@Req() request: IncomingMessage, @Body() body: unknown) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const input = dailyHabitCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, name, schedule } = input.data;
    const timezone = user.timezone ?? "UTC";
    const daySet = schedule?.weekdays ?? [1, 2, 3, 4, 5, 6, 7];
    return transaction(this.pool, async (client) => {
      const inserted = await client.query(
        `INSERT INTO "DailyHabit" ("userId", "id", "name", "timezone", "scheduledTime", "weekdays")
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ("userId", "id") DO NOTHING
         RETURNING "id", "name", "timezone", "archivedAt", "scheduledTime", "weekdays"`,
        [user.id, id, name, timezone, schedule?.time ?? null, daySet],
      );
      const row =
        inserted.rows[0] ??
        (
          await client.query(
            'SELECT "id", "name", "timezone", "archivedAt", "scheduledTime", "weekdays" FROM "DailyHabit" WHERE "userId" = $1 AND "id" = $2',
            [user.id, id],
          )
        ).rows[0];
      if (!row || row.archivedAt) throw missing();
      if (
        row.name !== name ||
        (schedule &&
          (row.scheduledTime !== schedule.time ||
            JSON.stringify(row.weekdays) !== JSON.stringify(daySet)))
      )
        throw authError(
          409,
          "CREATION_CONFLICT",
          "This habit ID has already been used.",
        );
      return { data: { id: row.id, name: row.name, timezone: row.timezone } };
    });
  }

  @Get("timetable")
  @Header("Cache-Control", "no-store")
  async timetable(
    @Req() request: IncomingMessage,
    @Query("from") from: unknown,
    @Query("to") to: unknown,
  ) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    if (
      !planDateSchema.safeParse(from).success ||
      !planDateSchema.safeParse(to).success
    )
      throw invalidRequest();
    const span = Date.parse(String(to)) - Date.parse(String(from));
    if (span < 0 || span > 30 * 86_400_000) throw invalidRequest();
    const timezone = user.timezone ?? "UTC";
    const { rows } = await this.pool.query<HabitTimetable["items"][number]>(
      `SELECT h."id", h."name", h."scheduledTime" AS time, h."weekdays",
          to_char((h."createdAt" AT TIME ZONE $4)::date, 'YYYY-MM-DD') AS "createdDay",
          ARRAY(SELECT to_char(c."day", 'YYYY-MM-DD') FROM "HabitCheckIn" c
            WHERE c."userId" = h."userId" AND c."habitId" = h."id" AND c."day" BETWEEN $2::date AND $3::date
            ORDER BY c."day") AS "checkedDays"
        FROM "DailyHabit" h WHERE h."userId" = $1 AND h."archivedAt" IS NULL
        ORDER BY h."scheduledTime" NULLS LAST, h."createdAt", h."id"`,
      [user.id, from, to, timezone],
    );
    const { rows: date } = await this.pool.query<{ today: string }>(
      `SELECT to_char((CURRENT_TIMESTAMP AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS today`,
      [timezone],
    );
    return { data: { today: date[0].today, items: rows } };
  }

  @Put(":id/schedule")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  async schedule(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    if (!validSessionId(id)) throw missing();
    const input = habitScheduleSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { rowCount } = await this.pool.query(
      `UPDATE "DailyHabit" SET "scheduledTime" = $3, "weekdays" = $4
        WHERE "userId" = $1 AND "id" = $2 AND "archivedAt" IS NULL`,
      [user.id, id, input.data.time, input.data.weekdays],
    );
    if (!rowCount) throw missing();
  }

  @Put(":id/completions/:day")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  async complete(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Param("day") day: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    if (!validSessionId(id)) throw missing();
    const input = habitCompletionSchema.safeParse(body);
    if (!input.success || !planDateSchema.safeParse(day).success)
      throw invalidRequest();
    await transaction(this.pool, async (client) => {
      const { rows } = await client.query<{
        started: boolean;
        available: boolean;
        weekdays: number[];
      }>(
        `SELECT ("createdAt" AT TIME ZONE $4)::date <= $3::date AS started,
            (CURRENT_TIMESTAMP AT TIME ZONE $4)::date >= $3::date AS available, "weekdays"
          FROM "DailyHabit" WHERE "userId" = $1 AND "id" = $2 AND "archivedAt" IS NULL FOR UPDATE`,
        [user.id, id, day, user.timezone ?? "UTC"],
      );
      const habit = rows[0];
      if (!habit) throw missing();
      const weekday = new Date(day + "T00:00:00Z").getUTCDay() || 7;
      if (
        !habit.available ||
        (input.data.completed &&
          (!habit.started || !habit.weekdays.includes(weekday)))
      )
        throw invalidRequest();
      const key = [user.id, id, day];
      await client.query(
        input.data.completed
          ? `INSERT INTO "HabitCheckIn" ("userId", "habitId", "day") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`
          : `DELETE FROM "HabitCheckIn" WHERE "userId" = $1 AND "habitId" = $2 AND "day" = $3`,
        key,
      );
    });
  }

  @Put(":id/check-in")
  @Header("Cache-Control", "no-store")
  async checkIn(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    const input = dailyHabitCheckInSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    if (!validSessionId(id)) throw missing();
    return transaction(this.pool, async (client) => {
      const habit = await client.query<{ day: string }>(
        `SELECT to_char(${localDay}, 'YYYY-MM-DD') AS "day"
         FROM "DailyHabit" h WHERE h."userId" = $1 AND h."id" = $2 AND h."archivedAt" IS NULL FOR SHARE`,
        [user.id, id],
      );
      const day = habit.rows[0]?.day;
      if (!day) throw missing();
      const key = [user.id, id, input.data.day];
      if (input.data.day !== day) {
        const previous = await client.query(
          'SELECT "checkedAt" FROM "HabitCheckIn" WHERE "userId" = $1 AND "habitId" = $2 AND "day" = $3',
          key,
        );
        if (previous.rowCount)
          return {
            data: {
              day: input.data.day,
              checkedAt: previous.rows[0].checkedAt,
            },
          };
        throw authError(
          409,
          "HABIT_DAY_CHANGED",
          "The habit day changed. Refresh and try again.",
        );
      }
      await client.query(
        `INSERT INTO "HabitCheckIn" ("userId", "habitId", "day") VALUES ($1, $2, $3)
         ON CONFLICT ("userId", "habitId", "day") DO NOTHING`,
        key,
      );
      const { rows } = await client.query(
        'SELECT "checkedAt" FROM "HabitCheckIn" WHERE "userId" = $1 AND "habitId" = $2 AND "day" = $3',
        key,
      );
      return { data: { day, checkedAt: rows[0].checkedAt } };
    });
  }

  @Get(":id/check-ins")
  @Header("Cache-Control", "no-store")
  async history(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request);
    if (!validSessionId(id)) throw missing();
    const key = [user.id, id];
    const habit = await this.pool.query(
      'SELECT 1 FROM "DailyHabit" WHERE "userId" = $1 AND "id" = $2',
      key,
    );
    if (!habit.rowCount) throw missing();
    const { rows } = await this.pool.query(
      `SELECT to_char("day", 'YYYY-MM-DD') AS "day", "checkedAt"
       FROM "HabitCheckIn" WHERE "userId" = $1 AND "habitId" = $2
       ORDER BY "day" DESC LIMIT 90`,
      key,
    );
    return { data: rows };
  }

  @Delete(":id")
  @Header("Cache-Control", "no-store")
  @HttpCode(204)
  async archive(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request, true);
    if (!validSessionId(id)) throw missing();
    const result = await this.pool.query(
      'UPDATE "DailyHabit" SET "archivedAt" = COALESCE("archivedAt", CURRENT_TIMESTAMP) WHERE "userId" = $1 AND "id" = $2',
      [user.id, id],
    );
    if (!result.rowCount) throw missing();
  }
}
