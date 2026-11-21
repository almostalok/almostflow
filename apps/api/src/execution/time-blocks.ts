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

type BlockRow = Omit<CalendarEventRecord, "startsAt" | "endsAt"> & {
  startsAt: Date;
  endsAt: Date;
};

type StoredBlock = BlockRow & {
  creationFingerprint: string;
  deletedAt: Date | null;
};

type BlockKey = [owner: string, id: string];

const columns = '"id", "title", "taskId", "startsAt", "endsAt", "version"';

function serialize(row: BlockRow): CalendarEventRecord {
  const { id, title, taskId, startsAt, endsAt, version } = row;
  return {
    id,
    title,
    taskId,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    version,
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

// An ambiguous midnight starts at the first occurrence. A missing midnight
// starts at the first instant after the gap, or at the next date if skipped.
const localDayBlocks = `WITH RECURSIVE midnights(midnight) AS (
  VALUES ($2::date::timestamp), (($2::date + 1)::timestamp)
), guesses AS (
  SELECT midnight,
         midnight AT TIME ZONE $3 AS normal,
         ((midnight - interval '2 days') AT TIME ZONE $3) + interval '48 hours' AS prior,
         ((midnight + interval '2 days') AT TIME ZONE $3) - interval '48 hours' AS following
  FROM midnights
), candidates AS (
  SELECT *,
         (SELECT min(candidate) FROM (VALUES (normal), (prior), (following)) AS v(candidate)
          WHERE candidate AT TIME ZONE $3 = midnight) AS exact,
         least(normal, prior, following) AS lo,
         greatest(normal, prior, following) AS hi
  FROM guesses
), gap_search(midnight, lo, hi) AS (
  SELECT midnight, lo, hi FROM candidates
  WHERE exact IS NULL AND lo AT TIME ZONE $3 < midnight AND hi AT TIME ZONE $3 > midnight
  UNION ALL
  SELECT midnight,
         CASE WHEN mid.value AT TIME ZONE $3 < midnight THEN mid.value ELSE lo END,
         CASE WHEN mid.value AT TIME ZONE $3 < midnight THEN hi ELSE mid.value END
  FROM gap_search
  CROSS JOIN LATERAL (SELECT date_trunc('milliseconds', lo + (hi - lo) / 2) AS value) AS mid
  WHERE hi - lo > interval '1 millisecond'
), boundaries AS (
  SELECT coalesce(exact, (
    SELECT hi FROM gap_search g WHERE g.midnight = c.midnight
      AND hi - lo <= interval '1 millisecond'
  ), normal) AS boundary
  FROM candidates c
), bounds AS (
  SELECT min(boundary) AS from_at, max(boundary) AS to_at FROM boundaries
)
SELECT ${columns} FROM "TimeBlock" CROSS JOIN bounds
WHERE "userId" = $1 AND "deletedAt" IS NULL
  AND from_at < to_at AND "startsAt" < to_at AND "endsAt" > from_at
ORDER BY "startsAt", "endsAt", "id"`;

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
) {
  const { id, title, startsAt, endsAt, taskId = null } = input;
  const key: BlockKey = [owner, id];
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([title, taskId, startsAt, endsAt]))
    .digest("hex");
  const existing = await lockBlock(client, key);
  if (existing) return replayCreation(existing, fingerprint);

  await requireTask(client, owner, taskId);
  const result = await client.query<BlockRow>(
    `INSERT INTO "TimeBlock"
      ("userId", "id", "title", "taskId", "startsAt", "endsAt", "creationFingerprint")
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ("userId", "id") DO NOTHING RETURNING ${columns}`,
    [...key, title, taskId, startsAt, endsAt, fingerprint],
  );
  if (result.rows[0])
    return { record: serialize(result.rows[0]), created: true };
  const winner = await lockBlock(client, key);
  if (!winner) throw missing();
  return replayCreation(winner, fingerprint);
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
    const result = await this.pool.query<BlockRow>(localDayBlocks, [
      user.id,
      day,
      timezone,
    ]);
    return { data: { day, timezone, items: result.rows.map(serialize) } };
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
      createBlock(client, user.id, input.data),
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
}
