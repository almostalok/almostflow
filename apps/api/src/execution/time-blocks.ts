import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  planDateSchema,
  timeBlockCreateSchema,
  timeBlockUpdateSchema,
  type CalendarDayRecord,
  type CalendarEventRecord,
  type TimeBlockCreate,
  type TimeBlockUpdate,
} from "@almostflow/contracts/execution";
import type { Pool, PoolClient } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import { authError, invalidRequest, type AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import {
  readVersion,
  recordId,
  requireExpectedOwner,
  requireJson,
} from "./controller.js";
import {
  calendarDayWindows,
  recurrenceOccurrence,
  recurrenceOccurrences,
  seriesLocalDay,
} from "./calendar-recurrence.js";

type Repeat = NonNullable<CalendarEventRecord["recurrence"]>;
type BlockRow = Omit<
  CalendarEventRecord,
  "startsAt" | "endsAt" | "recurrence"
> & {
  startsAt: Date;
  endsAt: Date;
  recurrenceFrequency: Repeat["frequency"] | null;
  recurrenceTimezone: string | null;
  recurrenceUntil: string | null;
};

type StoredBlock = BlockRow & {
  creationFingerprint: string;
  deletedAt: Date | null;
};

type BlockKey = [owner: string, id: string];
type OccurrenceKey = [...BlockKey, day: string];

type ExceptionRow = {
  blockId: string;
  day: string;
  cancelled: boolean;
  title: string | null;
  taskId: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  version: string;
};

const columns = `"id", "title", "taskId", "startsAt", "endsAt", "version",
   "recurrenceFrequency", "recurrenceTimezone",
   to_char("recurrenceUntil", 'YYYY-MM-DD') AS "recurrenceUntil"`;
const exceptionColumns = `"blockId", to_char("originalDay", 'YYYY-MM-DD') AS day,
    "cancelled", "title", "taskId", "startsAt", "endsAt", "version"`;

function repeatFor(row: BlockRow, day?: string): Repeat | undefined {
  const { recurrenceFrequency, recurrenceTimezone, recurrenceUntil, startsAt } =
    row;
  if (!recurrenceFrequency || !recurrenceTimezone) return undefined;
  return {
    day: day ?? seriesLocalDay(startsAt, recurrenceTimezone),
    frequency: recurrenceFrequency,
    timezone: recurrenceTimezone,
    until: recurrenceUntil,
    seriesVersion: row.version,
  };
}

function serialize(row: BlockRow): CalendarEventRecord {
  const { id, title, taskId, startsAt, endsAt, version } = row;
  const recurrence = repeatFor(row);
  return {
    id,
    title,
    taskId,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    version,
    ...(recurrence && { recurrence }),
  };
}

const missing = () => authError(404, "NOT_FOUND", "Time block not found.");
const changed = () =>
  authError(409, "VERSION_CONFLICT", "Time block was updated.");

async function lockBlock(client: PoolClient, key: BlockKey) {
  const { rows } = await client.query<StoredBlock>(
    `SELECT ${columns}, "creationFingerprint", "deletedAt" FROM "TimeBlock"
     WHERE "userId" = $1 AND "id" = $2 FOR UPDATE`,
    key,
  );
  return rows[0];
}

async function requireTask(
  client: PoolClient,
  owner: string,
  taskId: string | null,
) {
  if (taskId === null) return;
  const result = await client.query(
    `SELECT "id" FROM "Task"
     WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL FOR SHARE`,
    [owner, taskId],
  );
  if (result.rowCount !== 1)
    throw authError(404, "NOT_FOUND", "Task not found.");
}

function overrideRecord(
  series: BlockRow,
  exception: ExceptionRow,
): CalendarEventRecord | undefined {
  const recurrence = repeatFor(series, exception.day);
  if (
    !recurrence ||
    exception.cancelled ||
    exception.title === null ||
    !exception.startsAt ||
    !exception.endsAt
  )
    return undefined;
  return {
    id: series.id,
    title: exception.title,
    taskId: exception.taskId,
    startsAt: exception.startsAt.toISOString(),
    endsAt: exception.endsAt.toISOString(),
    version: exception.version,
    recurrence,
  };
}

async function listBlocks(
  client: PoolClient,
  owner: string,
  day: string,
  timezone: string,
): Promise<CalendarEventRecord[]> {
  await client.query(
    "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
  );
  const windows = calendarDayWindows(day, timezone);
  if (windows.length === 0) return [];
  const { fromAt } = windows[0];
  const { toAt } = windows[windows.length - 1];
  const overlaps = (startsAt: Date, endsAt: Date) =>
    windows.some((window) => startsAt < window.toAt && endsAt > window.fromAt);

  // A series date can differ from the viewing date. Include nearby exception keys
  // for suppression and every moved occurrence that overlaps the actual view.
  const { rows: exceptions } = await client.query<ExceptionRow>(
    `SELECT ${exceptionColumns} FROM "TimeBlockException"
     WHERE "userId" = $1 AND (
       "originalDay" BETWEEN ($2::date - 3) AND ($2::date + 3)
       OR ("startsAt" < $4 AND "endsAt" > $3)
     )`,
    [owner, day, fromAt, toAt],
  );
  const exceptionKeys = new Set(
    exceptions.map(({ blockId, day }) => blockId + "." + day),
  );
  const moved = exceptions.filter(
    ({ startsAt, endsAt, cancelled }) =>
      !cancelled && startsAt && endsAt && overlaps(startsAt, endsAt),
  );
  const { rows } = await client.query<BlockRow>(
    `SELECT ${columns} FROM "TimeBlock" WHERE "userId" = $1 AND "deletedAt" IS NULL
     AND (
       ("recurrenceFrequency" IS NULL AND "startsAt" < $4 AND "endsAt" > $3)
       OR ("recurrenceFrequency" IS NOT NULL AND (
         ("startsAt" < $4 AND ("recurrenceUntil" IS NULL OR "recurrenceUntil" >= $2::date - 3))
         OR "id" = ANY($5::uuid[])
       ))
     )`,
    [owner, day, fromAt, toAt, moved.map(({ blockId }) => blockId)],
  );

  const seriesById = new Map<string, BlockRow>();
  const items: CalendarEventRecord[] = [];
  for (const row of rows) {
    const base = serialize(row);
    if (!base.recurrence) {
      if (overlaps(row.startsAt, row.endsAt)) items.push(base);
      continue;
    }
    const { recurrence } = base;
    seriesById.set(row.id, row);
    for (const { day, startsAt, endsAt } of recurrenceOccurrences(
      { ...base, ...recurrence },
      fromAt,
      toAt,
    )) {
      if (
        !exceptionKeys.has(row.id + "." + day) &&
        overlaps(new Date(startsAt), new Date(endsAt))
      ) {
        items.push({
          ...base,
          startsAt,
          endsAt,
          recurrence: { ...recurrence, day },
        });
      }
    }
  }
  for (const exception of moved) {
    const series = seriesById.get(exception.blockId);
    const item = series && overrideRecord(series, exception);
    if (item) items.push(item);
  }
  return items.sort(
    (a, b) =>
      a.startsAt.localeCompare(b.startsAt) ||
      a.endsAt.localeCompare(b.endsAt) ||
      a.id.localeCompare(b.id) ||
      (a.recurrence?.day ?? "").localeCompare(b.recurrence?.day ?? ""),
  );
}

function replayCreation(row: StoredBlock, fingerprint: string) {
  if (row.deletedAt) throw missing();
  if (row.creationFingerprint !== fingerprint)
    throw authError(
      409,
      "CREATION_CONFLICT",
      "Time block ID was already used for another create request.",
    );
  return { record: serialize(row), created: false };
}

async function createBlock(
  client: PoolClient,
  owner: string,
  input: TimeBlockCreate,
  timezone: string,
) {
  const { id, title, startsAt, endsAt, taskId = null, repeat } = input;
  const key: BlockKey = [owner, id];
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        title,
        taskId,
        startsAt,
        endsAt,
        ...(repeat ? [repeat.frequency, repeat.until] : []),
      ]),
    )
    .digest("hex");
  const existing = await lockBlock(client, key);
  if (existing) return replayCreation(existing, fingerprint);

  if (repeat) {
    const anchorDay = seriesLocalDay(new Date(startsAt), timezone);
    if (
      !planDateSchema.safeParse(anchorDay).success ||
      Date.parse(endsAt) - Date.parse(startsAt) > 86_400_000 ||
      (repeat.until && repeat.until < anchorDay)
    )
      throw invalidRequest();
  }
  await requireTask(client, owner, taskId);
  const result = await client.query<BlockRow>(
    `INSERT INTO "TimeBlock"
      ("userId", "id", "title", "taskId", "startsAt", "endsAt", "creationFingerprint",
       "recurrenceFrequency", "recurrenceTimezone", "recurrenceUntil")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT ("userId", "id") DO NOTHING RETURNING ${columns}`,
    [
      ...key,
      title,
      taskId,
      startsAt,
      endsAt,
      fingerprint,
      repeat?.frequency ?? null,
      repeat ? timezone : null,
      repeat?.until ?? null,
    ],
  );
  if (result.rows[0])
    return { record: serialize(result.rows[0]), created: true };
  const winner = await lockBlock(client, key);
  if (!winner) throw missing();
  return replayCreation(winner, fingerprint);
}

async function changeOccurrence(
  client: PoolClient,
  key: OccurrenceKey,
  expectedVersion: string,
  changes: TimeBlockUpdate | null,
): Promise<CalendarEventRecord | undefined> {
  const [owner, id, day] = key;
  const row = await lockBlock(client, [owner, id]);
  if (!row || row.deletedAt) throw missing();
  const base = serialize(row);
  const { recurrence } = base;
  const original =
    recurrence && recurrenceOccurrence({ ...base, ...recurrence }, day);
  if (!original || !recurrence) throw missing();
  const { rows } = await client.query<ExceptionRow>(
    `SELECT ${exceptionColumns} FROM "TimeBlockException"
     WHERE "userId" = $1 AND "blockId" = $2 AND "originalDay" = $3`,
    key,
  );
  const exception = rows[0];
  if (exception?.cancelled) {
    if (!changes && BigInt(exception.version) === BigInt(expectedVersion) + 1n)
      return;
    throw missing();
  }
  const current = (exception && overrideRecord(row, exception)) ?? {
    ...base,
    startsAt: original.startsAt,
    endsAt: original.endsAt,
    recurrence: { ...recurrence, day },
  };
  if (current.version !== expectedVersion) throw changed();
  const updated = changes ? { ...current, ...changes } : undefined;
  if (updated) {
    if (
      updated.startsAt >= updated.endsAt ||
      Date.parse(updated.endsAt) - Date.parse(updated.startsAt) > 86_400_000
    )
      throw invalidRequest();
    if (
      updated.title === current.title &&
      updated.taskId === current.taskId &&
      updated.startsAt === current.startsAt &&
      updated.endsAt === current.endsAt
    )
      return current;
    if (updated.taskId !== current.taskId)
      await requireTask(client, owner, updated.taskId);
  }
  const nextVersion = String(BigInt(current.version) + 1n);
  await client.query(
    `INSERT INTO "TimeBlockException" ("userId", "blockId", "originalDay", "cancelled",
        "title", "taskId", "startsAt", "endsAt", "version")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT ("userId", "blockId", "originalDay") DO UPDATE SET
        "cancelled" = EXCLUDED."cancelled", "title" = EXCLUDED."title", "taskId" = EXCLUDED."taskId",
        "startsAt" = EXCLUDED."startsAt", "endsAt" = EXCLUDED."endsAt", "version" = EXCLUDED."version"`,
    [
      ...key,
      !updated,
      updated?.title ?? null,
      updated?.taskId ?? null,
      updated?.startsAt ?? null,
      updated?.endsAt ?? null,
      nextVersion,
    ],
  );
  return updated && { ...updated, version: nextVersion };
}

function occurrenceDay(value: string) {
  const result = planDateSchema.safeParse(value);
  if (!result.success) throw invalidRequest();
  return result.data;
}

@Controller("v1/events")
export class TimeBlockController {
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
  async list(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ): Promise<{ data: CalendarDayRecord }> {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const input = planDateSchema.safeParse(query.day);
    if (!input.success || Object.keys(query).length !== 1)
      throw invalidRequest();

    const day = input.data;
    const timezone = user.timezone ?? "UTC";
    const items = await transaction(this.pool, (client) =>
      listBlocks(client, user.id, day, timezone),
    );
    return { data: { day, timezone, items } };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async get(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const result = await this.pool.query<BlockRow>(
      `SELECT ${columns} FROM "TimeBlock"
       WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL`,
      [user.id, recordId(id)],
    );
    const row = result.rows[0];
    if (!row) throw missing();
    return { data: serialize(row) };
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
    const input = timeBlockCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { record, created } = await transaction(this.pool, (client) =>
      createBlock(client, user.id, input.data, user.timezone ?? "UTC"),
    );
    response.statusCode = created ? 201 : 200;
    return { data: record };
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async update(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = timeBlockUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const key: BlockKey = [user.id, recordId(id)];
    const version = readVersion(request);
    return transaction(this.pool, async (client) => {
      const row = await lockBlock(client, key);
      if (!row || row.deletedAt) throw missing();
      if (row.version !== version) throw changed();
      if (row.recurrenceFrequency)
        throw authError(409, "RECURRING_BLOCK", "Edit a specific occurrence.");
      const original = serialize(row);
      const updated = { ...original, ...input.data };
      if (updated.startsAt >= updated.endsAt) throw invalidRequest();
      if (
        updated.title === original.title &&
        updated.taskId === original.taskId &&
        updated.startsAt === original.startsAt &&
        updated.endsAt === original.endsAt
      )
        return { data: original };
      if (updated.taskId !== original.taskId)
        await requireTask(client, user.id, updated.taskId);

      const result = await client.query<BlockRow>(
        `UPDATE "TimeBlock" SET "title" = $3, "taskId" = $4, "startsAt" = $5,
         "endsAt" = $6, "version" = "version" + 1, "updatedAt" = CURRENT_TIMESTAMP
         WHERE "userId" = $1 AND "id" = $2 RETURNING ${columns}`,
        [
          ...key,
          updated.title,
          updated.taskId,
          updated.startsAt,
          updated.endsAt,
        ],
      );
      return { data: serialize(result.rows[0]) };
    });
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const key: BlockKey = [user.id, recordId(id)];
    const version = readVersion(request);
    await transaction(this.pool, async (client) => {
      const row = await lockBlock(client, key);
      if (!row) throw missing();
      if (row.deletedAt) {
        if (BigInt(row.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      if (row.version !== version) throw changed();
      await client.query(
        `UPDATE "TimeBlock" SET "deletedAt" = CURRENT_TIMESTAMP,
         "updatedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
         WHERE "userId" = $1 AND "id" = $2`,
        key,
      );
    });
  }

  @Patch(":id/occurrences/:day")
  @Header("Cache-Control", "no-store")
  async editOccurrence(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Param("day") day: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = timeBlockUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const key: OccurrenceKey = [user.id, recordId(id), occurrenceDay(day)];
    const version = readVersion(request);
    const data = await transaction(this.pool, (client) =>
      changeOccurrence(client, key, version, input.data),
    );
    return { data };
  }

  @Delete(":id/occurrences/:day")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async cancelOccurrence(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Param("day") day: string,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const key: OccurrenceKey = [user.id, recordId(id), occurrenceDay(day)];
    const version = readVersion(request);
    await transaction(this.pool, (client) =>
      changeOccurrence(client, key, version, null),
    );
  }
}
