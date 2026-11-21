import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  workoutCreateSchema,
  workoutFinishSchema,
  workoutSetCreateSchema,
  type WorkoutHistory,
  type WorkoutSession,
  type WorkoutSet,
} from "@almostflow/contracts/health";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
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
import { requireExpectedOwner, requireJson } from "../execution/controller.js";

const sessionColumns = '"id", "title", "startedAt", "endedAt"';
const setColumns =
  '"id", "exerciseName", "position", "reps", "loadKg"::float8 AS "loadKg", "durationSeconds"';
type SessionRow = Pick<WorkoutSession, "id" | "title"> & {
  startedAt: Date;
  endedAt: Date | null;
};
type Key = [string, string];

function missing() {
  return authError(404, "NOT_FOUND", "Workout session not found.");
}

function creationConflict() {
  return authError(409, "CREATION_CONFLICT", "This ID is already in use.");
}

function closed() {
  return authError(
    409,
    "WORKOUT_FINISHED",
    "This workout is already finished.",
  );
}

function readPage(query: Record<string, unknown>) {
  const { limit = "25", cursor } = query;
  if (
    Object.keys(query).some((key) => key !== "limit" && key !== "cursor") ||
    typeof limit !== "string" ||
    !/^[1-9][0-9]?$/.test(limit) ||
    Number(limit) > 50
  ) {
    throw invalidRequest();
  }
  const page = {
    limit: Number(limit),
    startedAt: null as string | null,
    id: null as string | null,
  };
  if (cursor === undefined) return page;
  if (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(cursor))
    throw invalidRequest();
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidRequest();
  }
  if (!Array.isArray(decoded) || decoded.length !== 2) throw invalidRequest();
  const startedAt = workoutCreateSchema.shape.startedAt.safeParse(decoded[0]);
  const id = workoutCreateSchema.shape.id.safeParse(decoded[1]);
  if (!startedAt.success || !id.success) throw invalidRequest();
  return { ...page, startedAt: startedAt.data, id: id.data };
}

function serialize(row: SessionRow, sets: WorkoutSet[]): WorkoutSession {
  return {
    id: row.id,
    title: row.title,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    status: row.endedAt ? "COMPLETED" : "IN_PROGRESS",
    sets,
  };
}

async function lockedSession(client: PoolClient, key: Key) {
  const { rows } = await client.query<SessionRow>(
    `SELECT ${sessionColumns} FROM "WorkoutSession"
     WHERE "userId" = $1 AND "id" = $2 FOR UPDATE`,
    key,
  );
  if (!rows[0]) throw missing();
  return rows[0];
}

async function readSets(client: PoolClient, key: Key) {
  const { rows } = await client.query<WorkoutSet>(
    `SELECT ${setColumns} FROM "WorkoutSet"
     WHERE "userId" = $1 AND "sessionId" = $2 ORDER BY "position"`,
    key,
  );
  return rows;
}

@Controller("v1/workouts/sessions")
export class WorkoutController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async owner(request: IncomingMessage, mutation = false) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    if (mutation) requireJson(request);
    return user.id;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async history(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ): Promise<{ data: WorkoutHistory }> {
    const owner = await this.owner(request);
    const page = readPage(query);
    const { rows } = await this.pool.query<SessionRow & { sets: WorkoutSet[] }>(
      `SELECT w.*,
              COALESCE((SELECT jsonb_agg(s ORDER BY s."position")
                        FROM (SELECT ${setColumns} FROM "WorkoutSet"
                              WHERE "userId" = $1 AND "sessionId" = w."id") s), '[]'::jsonb) AS "sets"
       FROM (SELECT ${sessionColumns} FROM "WorkoutSession"
             WHERE "userId" = $1
               AND ($2::timestamptz IS NULL OR ("startedAt", "id") < ($2::timestamptz, $3::uuid))
             ORDER BY "startedAt" DESC, "id" DESC LIMIT $4) w
       ORDER BY w."startedAt" DESC, w."id" DESC`,
      [owner, page.startedAt, page.id, page.limit + 1],
    );
    const items = rows
      .slice(0, page.limit)
      .map((row) => serialize(row, row.sets));
    const last = items.at(-1);
    const nextCursor =
      rows.length > page.limit && last
        ? Buffer.from(JSON.stringify([last.startedAt, last.id])).toString(
            "base64url",
          )
        : null;
    return { data: { items, nextCursor } };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    const input = workoutCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, title, startedAt } = input.data;
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const result = await client.query<SessionRow>(
        `INSERT INTO "WorkoutSession" ("userId", "id", "title", "startedAt")
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING ${sessionColumns}`,
        [...key, title, startedAt],
      );
      const created = result.rows[0];
      if (created) return { data: serialize(created, []) };
      const existing = await lockedSession(client, key);
      if (
        existing.title !== title ||
        existing.startedAt.toISOString() !== startedAt
      )
        throw creationConflict();
      response.statusCode = 200;
      return { data: serialize(existing, await readSets(client, key)) };
    });
  }

  @Post(":id/sets")
  @Header("Cache-Control", "no-store")
  async addSet(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    if (!validSessionId(id)) throw missing();
    const input = workoutSetCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const session = await lockedSession(client, key);
      const {
        id: setId,
        exerciseName,
        reps,
        loadKg,
        durationSeconds,
      } = input.data;
      const { rows } = await client.query<WorkoutSet>(
        `SELECT ${setColumns} FROM "WorkoutSet" WHERE "userId" = $1 AND "sessionId" = $2 AND "id" = $3`,
        [...key, setId],
      );
      const existing = rows[0];
      if (existing) {
        if (
          existing.exerciseName !== exerciseName ||
          existing.reps !== reps ||
          existing.loadKg !== loadKg ||
          existing.durationSeconds !== durationSeconds
        )
          throw creationConflict();
        response.statusCode = 200;
        return { data: existing };
      }
      if (session.endedAt) throw closed();
      const position = await client.query<{ next: number }>(
        `SELECT COALESCE(MAX("position"), 0) + 1 AS next
         FROM "WorkoutSet" WHERE "userId" = $1 AND "sessionId" = $2`,
        key,
      );
      const next = position.rows[0].next;
      if (next > 200)
        throw authError(
          409,
          "WORKOUT_SET_LIMIT",
          "This workout already has 200 sets.",
        );
      const result = await client.query<WorkoutSet>(
        `INSERT INTO "WorkoutSet"
           ("userId", "sessionId", "id", "exerciseName", "position", "reps", "loadKg", "durationSeconds")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${setColumns}`,
        [...key, setId, exerciseName, next, reps, loadKg, durationSeconds],
      );
      return { data: result.rows[0] };
    });
  }

  @Post(":id/finish")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async finish(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const owner = await this.owner(request, true);
    if (!validSessionId(id)) throw missing();
    const input = workoutFinishSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const endedAt = input.data.endedAt;
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const session = await lockedSession(client, key);
      if (session.endedAt && session.endedAt.toISOString() !== endedAt)
        throw closed();
      if (Date.parse(endedAt) <= session.startedAt.getTime())
        throw invalidRequest();
      if (!session.endedAt) {
        await client.query(
          'UPDATE "WorkoutSession" SET "endedAt" = $3 WHERE "userId" = $1 AND "id" = $2',
          [...key, endedAt],
        );
        session.endedAt = new Date(endedAt);
      }
      return { data: serialize(session, await readSets(client, key)) };
    });
  }
}
