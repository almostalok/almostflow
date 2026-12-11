import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  focusPauseSchema,
  focusStartSchema,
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

const columns =
  '"id", "taskId", "startedAt", "endedAt", "targetMinutes", "pausedAt", "pausedMs", CASE WHEN "endedAt" IS NOT NULL THEN GREATEST(0, floor(EXTRACT(EPOCH FROM ("endedAt" - "startedAt")) - "pausedMs" / 1000.0))::int END AS "durationSeconds"';
const missing = () => authError(404, "NOT_FOUND", "Focus session not found.");

@Controller("v1/focus-sessions")
export class FocusController {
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
    requireExpectedOwner(request, user.id);
    const { rows } = await this.pool.query(
      `SELECT ${columns} FROM "FocusSession" WHERE "userId" = $1
       ORDER BY "endedAt" IS NOT NULL, "startedAt" DESC, "id" LIMIT 30`,
      [user.id],
    );
    return { data: rows };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async start(@Req() request: IncomingMessage, @Body() body: unknown) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const input = focusStartSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, taskId, targetMinutes = null } = input.data;
    return transaction(this.pool, async (client) => {
      const key = [user.id, id];
      const read = () =>
        client.query(
          `SELECT ${columns} FROM "FocusSession" WHERE "userId" = $1 AND "id" = $2`,
          key,
        );
      const existing = (await read()).rows[0];
      if (existing) {
        if (
          existing.taskId !== taskId ||
          existing.targetMinutes !== targetMinutes
        )
          throw authError(
            409,
            "CREATION_CONFLICT",
            "This focus session ID is already in use.",
          );
        return { data: existing };
      }
      if (taskId) {
        const task = await client.query(
          'SELECT 1 FROM "Task" WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL FOR SHARE',
          [user.id, taskId],
        );
        if (!task.rowCount)
          throw authError(404, "NOT_FOUND", "Task not found.");
      }
      const result = await client.query(
        `INSERT INTO "FocusSession" ("userId", "id", "taskId", "targetMinutes") VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING RETURNING ${columns}`,
        [...key, taskId, targetMinutes],
      );
      const record = result.rows[0] ?? (await read()).rows[0];
      if (!record)
        throw authError(
          409,
          "FOCUS_ALREADY_ACTIVE",
          "Stop the current focus session before starting another.",
        );
      if (record.taskId !== taskId || record.targetMinutes !== targetMinutes)
        throw authError(
          409,
          "CREATION_CONFLICT",
          "This focus session ID is already in use.",
        );
      return { data: record };
    });
  }

  @Put(":id/pause")
  @Header("Cache-Control", "no-store")
  async pause(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    if (!validSessionId(id)) throw missing();
    const input = focusPauseSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { rows } = await this.pool.query(
      `UPDATE "FocusSession" SET
        "pausedMs" = "pausedMs" + CASE WHEN $3 THEN 0 ELSE
          COALESCE(GREATEST(0, floor(EXTRACT(EPOCH FROM (statement_timestamp() - "pausedAt")) * 1000)::bigint), 0) END,
        "pausedAt" = CASE WHEN $3 THEN COALESCE("pausedAt", GREATEST("startedAt", statement_timestamp())) ELSE NULL END
       WHERE "userId" = $1 AND "id" = $2 AND "endedAt" IS NULL RETURNING ${columns}`,
      [user.id, id, input.data.paused],
    );
    if (!rows[0]) throw missing();
    return { data: rows[0] };
  }

  @Post(":id/stop")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async stop(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    if (!validSessionId(id)) throw missing();
    const key = [user.id, id];
    const changed = await this.pool.query(
      `UPDATE "FocusSession" SET "endedAt" = GREATEST("startedAt", statement_timestamp()),
         "pausedMs" = "pausedMs" + COALESCE(GREATEST(0, floor(EXTRACT(EPOCH FROM (statement_timestamp() - "pausedAt")) * 1000)::bigint), 0),
         "pausedAt" = NULL
       WHERE "userId" = $1 AND "id" = $2 AND "endedAt" IS NULL RETURNING ${columns}`,
      key,
    );
    const row =
      changed.rows[0] ??
      (
        await this.pool.query(
          `SELECT ${columns} FROM "FocusSession" WHERE "userId" = $1 AND "id" = $2`,
          key,
        )
      ).rows[0];
    if (!row) throw missing();
    return { data: row };
  }
}
