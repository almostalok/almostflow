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
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  followUpReminderCreateSchema,
  followUpReminderUpdateSchema,
  type FollowUpReminder,
  type FollowUpRemindersPage,
} from "@almostflow/contracts/communications";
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
import {
  readVersion,
  requireExpectedOwner,
  requireJson,
} from "../execution/controller.js";
import { listCursor, pageInputs } from "../knowledge/notes.js";

type Key = [owner: string, reminderId: string];
type PublicRow = Pick<FollowUpReminder, "id" | "draftId" | "version"> & {
  dueAt: Date;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
type ReminderRow = PublicRow & { originalDueAt: Date; deletedAt: Date | null };
const columns =
  '"id","draftId","dueAt","completedAt","version","createdAt","updatedAt"';
const storedColumns = columns + ',"originalDueAt","deletedAt"';

function record({
  id,
  draftId,
  dueAt,
  completedAt,
  version,
  createdAt,
  updatedAt,
}: PublicRow): FollowUpReminder {
  return {
    id,
    draftId,
    version,
    dueAt: dueAt.toISOString(),
    status: completedAt ? "DONE" : "PENDING",
    completedAt: completedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}
function missing() {
  return authError(404, "NOT_FOUND", "Follow-up reminder not found.");
}
function reminderKey(owner: string, id: string): Key {
  if (!validSessionId(id)) throw missing();
  return [owner, id];
}
function verifyVersion(currentVersion: string, expected: string) {
  if (currentVersion !== expected) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "This reminder was updated. Reload before saving.",
        details: { currentVersion },
      },
      409,
    );
  }
}
async function readRow(
  db: Pool | PoolClient,
  key: Key,
  lock: "" | "FOR UPDATE" = "",
) {
  const {
    rows: [row],
  } = await db.query<ReminderRow>(
    `SELECT ${storedColumns} FROM "FollowUpReminder" WHERE "userId"=$1 AND "id"=$2 ${lock}`,
    key,
  );
  if (!row) throw missing();
  return row;
}

@Controller("v1/communications/follow-ups")
export class FollowUpReminderController {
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
    return user.id;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Req() request: IncomingMessage,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: FollowUpRemindersPage }> {
    const owner = await this.owner(request);
    const { limit, cursor } = pageInputs(raw, 50, 50);
    const [dueAt, id] = listCursor(cursor);
    const { rows } = await this.pool.query<PublicRow>(
      `SELECT ${columns} FROM "FollowUpReminder" WHERE "userId"=$1 AND "deletedAt" IS NULL
       AND ($2::timestamptz IS NULL OR ("dueAt","id") > ($2::timestamptz,$3::uuid))
       ORDER BY "dueAt","id" LIMIT $4`,
      [owner, dueAt, id, limit + 1],
    );
    const items = rows.slice(0, limit).map(record);
    const last = items.at(-1);
    const nextCursor =
      rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.dueAt, last.id])).toString(
            "base64url",
          )
        : null;
    return { data: { items, nextCursor } };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async detail(@Req() request: IncomingMessage, @Param("id") id: string) {
    const row = await readRow(
      this.pool,
      reminderKey(await this.owner(request), id),
    );
    if (row.deletedAt) throw missing();
    return { data: record(row) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    requireJson(request);
    const input = followUpReminderCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, draftId, dueAt } = input.data;
    const key: Key = [owner, id];
    return transaction(this.pool, async (client) => {
      const draft = await client.query(
        'SELECT 1 FROM "EmailDraft" WHERE "userId"=$1 AND "id"=$2 AND "deletedAt" IS NULL FOR SHARE',
        [owner, draftId],
      );
      if (!draft.rowCount)
        throw authError(404, "NOT_FOUND", "Email draft not found.");
      const {
        rows: [created],
      } = await client.query<ReminderRow>(
        `INSERT INTO "FollowUpReminder" ("userId","id","draftId","dueAt","originalDueAt") VALUES ($1,$2,$3,$4,$4)
         ON CONFLICT DO NOTHING RETURNING ${storedColumns}`,
        [...key, draftId, dueAt],
      );
      if (created) return { data: record(created) };
      const existing = await readRow(client, key);
      if (existing.deletedAt) throw missing();
      if (
        existing.draftId !== draftId ||
        existing.originalDueAt.toISOString() !== dueAt
      ) {
        throw authError(
          409,
          "CREATION_CONFLICT",
          "This reminder ID is already in use.",
        );
      }
      response.statusCode = 200;
      return { data: record(existing) };
    });
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async update(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const key = reminderKey(await this.owner(request, true), id);
    requireJson(request);
    const version = readVersion(request);
    const patch = followUpReminderUpdateSchema.safeParse(body);
    if (!patch.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      const current = await readRow(client, key, "FOR UPDATE");
      if (current.deletedAt) throw missing();
      verifyVersion(current.version, version);
      const { dueAt, status } = patch.data;
      const {
        rows: [updated],
      } = await client.query<ReminderRow>(
        `UPDATE "FollowUpReminder" SET "dueAt"=COALESCE($3::timestamptz,"dueAt"),
         "completedAt"=CASE $4::text WHEN 'DONE' THEN COALESCE("completedAt",statement_timestamp())
                                    WHEN 'PENDING' THEN NULL ELSE "completedAt" END,
         "version"="version"+1,"updatedAt"=statement_timestamp()
         WHERE "userId"=$1 AND "id"=$2 RETURNING ${storedColumns}`,
        [...key, dueAt ?? null, status ?? null],
      );
      return { data: record(updated) };
    });
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<void> {
    const key = reminderKey(await this.owner(request, true), id);
    const version = readVersion(request);
    await transaction(this.pool, async (client) => {
      const current = await readRow(client, key, "FOR UPDATE");
      if (current.deletedAt) {
        if (BigInt(current.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      verifyVersion(current.version, version);
      await client.query(
        `UPDATE "FollowUpReminder" SET "deletedAt"=statement_timestamp(),"updatedAt"=statement_timestamp(),
         "version"="version"+1 WHERE "userId"=$1 AND "id"=$2`,
        key,
      );
    });
  }
}
