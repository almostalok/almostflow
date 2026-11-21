import { Controller, Get, Header, Inject, Query, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { Pool } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import { invalidRequest, type AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL } from "../database.js";

function readOptions(query: Record<string, unknown>, owner: string) {
  const { cursor, limit = "50" } = query;
  if (
    Object.keys(query).some((key) => key !== "cursor" && key !== "limit") ||
    typeof limit !== "string" ||
    !/^(?:[1-9]|[1-9][0-9]|100)$/.test(limit)
  ) {
    throw invalidRequest();
  }
  let after = "0";
  if (cursor !== undefined) {
    if (typeof cursor !== "string" || !cursor.startsWith(owner + "."))
      throw invalidRequest();
    after = cursor.slice(owner.length + 1);
    if (
      !/^(?:0|[1-9][0-9]{0,18})$/.test(after) ||
      BigInt(after) > 9_223_372_036_854_775_807n
    ) {
      throw invalidRequest();
    }
  }
  return { after, limit: Number(limit) };
}

@Controller("v1/sync")
export class TaskSyncController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get("tasks")
  @Header("Cache-Control", "no-store")
  async changes(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ) {
    const { user } = await this.auth.authenticated(request);
    const { after, limit } = readOptions(query, user.id);
    const { rows } = await this.pool.query<{
      sequence: string;
      taskId: string;
      version: string;
      record: unknown;
    }>(
      `SELECT "sequence"::text, "taskId", "version"::text, "record"
       FROM "TaskSyncChange"
       WHERE "userId" = $1 AND "sequence" > $2
       ORDER BY "TaskSyncChange"."sequence" LIMIT $3`,
      [user.id, after, limit + 1],
    );
    const page = rows.slice(0, limit);
    return {
      data: {
        changes: page.map(({ taskId, version, record }) => ({
          taskId,
          version,
          record,
        })),
        cursor: user.id + "." + (page.at(-1)?.sequence ?? after),
        hasMore: rows.length > limit,
      },
    };
  }
}
