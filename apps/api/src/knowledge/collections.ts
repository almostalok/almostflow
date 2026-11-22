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
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  collectionCreateSchema,
  collectionUpdateSchema,
  type CollectionRecord,
  type CollectionsPage,
  type NotesPage,
} from "@almostflow/contracts/knowledge";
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
import { listCursor, pageInputs, summary, type SummaryRow } from "./notes.js";

type Key = [string, string];
type CollectionState = SummaryRow & {
  deletedAt: Date | null;
  originalTitle: string;
};
type CollectionRow = CollectionState & { noteCount: number };
const columns =
  'c."id", c."title", c."version", c."createdAt", c."updatedAt", c."deletedAt", c."originalTitle"';
const count = `(SELECT COUNT(*)::int
  FROM "CollectionNote" cn JOIN "Note" n ON n."userId"=cn."userId" AND n."id"=cn."noteId"
  WHERE cn."userId"=c."userId" AND cn."collectionId"=c."id" AND n."deletedAt" IS NULL) AS "noteCount"`;

function missing(type: "Collection" | "Note" = "Collection") {
  return authError(404, "NOT_FOUND", type + " not found.");
}
function checkedId(id: string, type: "Collection" | "Note" = "Collection") {
  if (!validSessionId(id)) throw missing(type);
  return id;
}
function verifyVersion(expected: string, actual: string) {
  if (expected !== actual) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "Collection was updated.",
        details: { currentVersion: actual },
      },
      409,
    );
  }
}

async function readCollection(
  client: PoolClient,
  key: Key,
): Promise<CollectionRecord> {
  const { rows } = await client.query<CollectionRow>(
    `SELECT ${columns}, ${count} FROM "Collection" c
     WHERE c."userId"=$1 AND c."id"=$2 AND c."deletedAt" IS NULL`,
    key,
  );
  const row = rows[0];
  if (!row) throw missing();
  return { ...summary(row), noteCount: row.noteCount };
}

async function collectionState(
  client: PoolClient,
  key: Key,
  lock: "FOR SHARE" | "FOR UPDATE",
) {
  const { rows } = await client.query<CollectionState>(
    `SELECT ${columns} FROM "Collection" c WHERE c."userId"=$1 AND c."id"=$2 ${lock}`,
    key,
  );
  if (!rows[0]) throw missing();
  return rows[0];
}

function pageWithCursor<T extends { id: string; updatedAt: string }>(
  items: T[],
  limit: number,
) {
  const page = items.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    items.length > limit && last
      ? Buffer.from(JSON.stringify([last.updatedAt, last.id])).toString(
          "base64url",
        )
      : null;
  return { items: page, nextCursor };
}

@Controller("v1/collections")
export class CollectionController {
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
  ): Promise<{ data: CollectionsPage }> {
    const owner = await this.owner(request);
    const { limit, cursor } = pageInputs(raw, 50, 100);
    const [updatedAt, id] = listCursor(cursor);
    const { rows } = await this.pool.query<CollectionRow>(
      `SELECT ${columns}, ${count} FROM (
         SELECT * FROM "Collection" WHERE "userId"=$1 AND "deletedAt" IS NULL
         AND ($2::timestamptz IS NULL OR ("updatedAt","id") < ($2::timestamptz,$3::uuid))
         ORDER BY "updatedAt" DESC, "id" DESC LIMIT $4
       ) c ORDER BY c."updatedAt" DESC, c."id" DESC`,
      [owner, updatedAt, id, limit + 1],
    );
    return {
      data: pageWithCursor(
        rows.map((row) => ({ ...summary(row), noteCount: row.noteCount })),
        limit,
      ),
    };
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
    const input = collectionCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, title } = input.data;
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const { rows } = await client.query<CollectionState>(
        `INSERT INTO "Collection" AS c ("userId","id","title","originalTitle")
         VALUES ($1,$2,$3,$3) ON CONFLICT DO NOTHING RETURNING ${columns}`,
        [...key, title],
      );
      if (rows[0]) return { data: { ...summary(rows[0]), noteCount: 0 } };
      const existing = await collectionState(client, key, "FOR SHARE");
      if (existing.deletedAt) throw missing();
      if (existing.originalTitle !== title) {
        throw authError(409, "CREATION_CONFLICT", "This ID is already in use.");
      }
      response.statusCode = 200;
      return { data: await readCollection(client, key) };
    });
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async rename(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const owner = await this.owner(request, true);
    requireJson(request);
    const key: Key = [owner, checkedId(id)];
    const version = readVersion(request);
    const input = collectionUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      const current = await collectionState(client, key, "FOR UPDATE");
      if (current.deletedAt) throw missing();
      verifyVersion(version, current.version);
      await client.query(
        `UPDATE "Collection" SET "title"=$3, "version"="version"+1, "updatedAt"=statement_timestamp()
         WHERE "userId"=$1 AND "id"=$2`,
        [...key, input.data.title],
      );
      return { data: await readCollection(client, key) };
    });
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<void> {
    const owner = await this.owner(request, true);
    const key: Key = [owner, checkedId(id)];
    const version = readVersion(request);
    await transaction(this.pool, async (client) => {
      const current = await collectionState(client, key, "FOR UPDATE");
      if (current.deletedAt) {
        if (BigInt(current.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      verifyVersion(version, current.version);
      await client.query(
        'DELETE FROM "CollectionNote" WHERE "userId"=$1 AND "collectionId"=$2',
        key,
      );
      await client.query(
        `UPDATE "Collection" SET "deletedAt"=CURRENT_TIMESTAMP, "updatedAt"=CURRENT_TIMESTAMP,
          "version"="version"+1 WHERE "userId"=$1 AND "id"=$2`,
        key,
      );
    });
  }

  @Get(":id/notes")
  @Header("Cache-Control", "no-store")
  async members(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: NotesPage }> {
    const owner = await this.owner(request);
    const key: Key = [owner, checkedId(id)];
    const { limit, cursor } = pageInputs(raw, 50, 100);
    const [updatedAt, noteId] = listCursor(cursor);
    return transaction(this.pool, async (client) => {
      const current = await collectionState(client, key, "FOR SHARE");
      if (current.deletedAt) throw missing();
      const { rows } = await client.query<SummaryRow>(
        `SELECT n."id", n."title", n."version", n."createdAt", n."updatedAt"
         FROM "CollectionNote" cn JOIN "Note" n ON n."userId"=cn."userId" AND n."id"=cn."noteId"
         WHERE cn."userId"=$1 AND cn."collectionId"=$2 AND n."deletedAt" IS NULL
          AND ($3::timestamptz IS NULL OR (n."updatedAt",n."id") < ($3::timestamptz,$4::uuid))
         ORDER BY n."updatedAt" DESC, n."id" DESC LIMIT $5`,
        [...key, updatedAt, noteId, limit + 1],
      );
      return { data: pageWithCursor(rows.map(summary), limit) };
    });
  }

  private async membership(
    request: IncomingMessage,
    id: string,
    noteId: string,
    link: boolean,
  ): Promise<void> {
    const owner = await this.owner(request, true);
    const key: Key = [owner, checkedId(id)];
    const member = checkedId(noteId, "Note");
    await transaction(this.pool, async (client) => {
      const current = await collectionState(client, key, "FOR UPDATE");
      if (current.deletedAt) throw missing();
      const note = await client.query(
        `SELECT 1 FROM "Note" WHERE "userId"=$1 AND "id"=$2
         ${link ? 'AND "deletedAt" IS NULL' : ""} FOR SHARE`,
        [owner, member],
      );
      if (!note.rowCount) throw missing("Note");
      await client.query(
        link
          ? 'INSERT INTO "CollectionNote" ("userId","collectionId","noteId") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING'
          : 'DELETE FROM "CollectionNote" WHERE "userId"=$1 AND "collectionId"=$2 AND "noteId"=$3',
        [...key, member],
      );
    });
  }

  @Put(":id/notes/:noteId")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  link(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Param("noteId") noteId: string,
  ) {
    return this.membership(request, id, noteId, true);
  }

  @Delete(":id/notes/:noteId")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  unlink(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Param("noteId") noteId: string,
  ) {
    return this.membership(request, id, noteId, false);
  }
}
