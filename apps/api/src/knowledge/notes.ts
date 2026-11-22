import { createHash } from "node:crypto";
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
  noteCreateSchema,
  noteSearchQuerySchema,
  noteUpdateSchema,
  noteVersionSchema,
  type NoteHistory,
  type NoteRecord,
  type NoteRevision,
  type NotesPage,
  type NoteSummary,
  type NoteSearchResult,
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

import { attachmentFixtureStore } from "./attachment-fixture.js";
type Key = [string, string];
export type SummaryRow = Omit<NoteSummary, "createdAt" | "updatedAt"> & {
  createdAt: Date;
  updatedAt: Date;
};
type NoteRow = SummaryRow & {
  body: string;
  creationFingerprint: string;
  deletedAt: Date | null;
};
type RevisionRow = Omit<NoteRevision, "savedAt"> & { savedAt: Date };

const summaryColumns = '"id", "title", "version", "createdAt", "updatedAt"';
const noteColumns =
  summaryColumns + ', "body", "creationFingerprint", "deletedAt"';
const revisionColumns =
  '"version", "title", "body", "savedAt", "restoredFromVersion"';

function missing(revision = false) {
  return authError(
    404,
    "NOT_FOUND",
    revision ? "Revision not found." : "Note not found.",
  );
}
function routeId(id: string) {
  if (!validSessionId(id)) throw missing();
  return id;
}
function verifyVersion(current: string, expected: string) {
  if (current !== expected) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "Note was updated.",
        details: { currentVersion: current },
      },
      409,
    );
  }
}
export function summary(row: SummaryRow): NoteSummary {
  return {
    id: row.id,
    title: row.title,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
function note(row: NoteRow): NoteRecord {
  return { ...summary(row), body: row.body };
}

export function pageInputs(
  query: Record<string, unknown>,
  fallback: number,
  max: number,
) {
  const { limit = String(fallback), cursor } = query;
  if (
    Object.keys(query).some((key) => key !== "limit" && key !== "cursor") ||
    typeof limit !== "string" ||
    !/^[1-9][0-9]{0,2}$/.test(limit) ||
    Number(limit) > max
  ) {
    throw invalidRequest();
  }
  return { limit: Number(limit), cursor };
}

export function listCursor(value: unknown): [string | null, string | null] {
  if (value === undefined) return [null, null];
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value))
    throw invalidRequest();
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw invalidRequest();
  }
  if (!Array.isArray(decoded) || decoded.length !== 2) throw invalidRequest();
  const [updatedAt, id] = decoded;
  if (
    typeof updatedAt !== "string" ||
    !/^[0-9]{4}-/.test(updatedAt) ||
    updatedAt.startsWith("0000") ||
    !Number.isFinite(Date.parse(updatedAt)) ||
    new Date(updatedAt).toISOString() !== updatedAt ||
    typeof id !== "string" ||
    !validSessionId(id)
  ) {
    throw invalidRequest();
  }
  return [updatedAt, id];
}

async function activeRow(
  db: Pool | PoolClient,
  key: Key,
  lock: "" | "FOR UPDATE" | "FOR SHARE" = "",
): Promise<NoteRow> {
  const { rows } = await db.query<NoteRow>(
    `SELECT ${noteColumns} FROM "Note" WHERE "userId"=$1 AND "id"=$2 AND "deletedAt" IS NULL ${lock}`,
    key,
  );
  if (!rows[0]) throw missing();
  return rows[0];
}
async function insertRevision(
  client: PoolClient,
  key: Key,
  current: NoteRow,
  source: string | null,
) {
  await client.query(
    `INSERT INTO "NoteRevision" ("userId", "noteId", "version", "title", "body", "savedAt", "restoredFromVersion")
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      ...key,
      current.version,
      current.title,
      current.body,
      current.updatedAt,
      source,
    ],
  );
}
async function saveRevision(
  client: PoolClient,
  key: Key,
  content: Pick<NoteRecord, "title" | "body">,
  source: string | null,
) {
  const { rows } = await client.query<NoteRow>(
    `UPDATE "Note" SET "title"=$3, "body"=$4, "version"="version"+1, "updatedAt"=statement_timestamp()
     WHERE "userId"=$1 AND "id"=$2 RETURNING ${noteColumns}`,
    [...key, content.title, content.body],
  );
  const updated = rows[0];
  await insertRevision(client, key, updated, source);
  return note(updated);
}

@Controller("v1/notes")
export class NoteController {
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
  ): Promise<{ data: NotesPage }> {
    const owner = await this.owner(request);
    const { limit, cursor } = pageInputs(raw, 50, 100);
    const [updatedAt, id] = listCursor(cursor);
    const { rows } = await this.pool.query<SummaryRow>(
      `SELECT ${summaryColumns} FROM "Note" WHERE "userId"=$1 AND "deletedAt" IS NULL
       AND ($2::timestamptz IS NULL OR ("updatedAt","id") < ($2::timestamptz,$3::uuid))
       ORDER BY "updatedAt" DESC, "id" DESC LIMIT $4`,
      [owner, updatedAt, id, limit + 1],
    );
    const items = rows.slice(0, limit).map(summary);
    const last = items.at(-1);
    const nextCursor =
      rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.updatedAt, last.id])).toString(
            "base64url",
          )
        : null;
    return { data: { items, nextCursor } };
  }

  @Get("search")
  @Header("Cache-Control", "no-store")
  async search(
    @Req() request: IncomingMessage,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: NoteSearchResult }> {
    const owner = await this.owner(request);
    const input = noteSearchQuerySchema.safeParse(raw);
    if (!input.success) throw invalidRequest();
    const { q, limit = 25 } = input.data;
    const { rows } = await this.pool.query<SummaryRow>(
      `WITH search AS (
         SELECT plainto_tsquery('pg_catalog.simple', $2) AS query,
           tsvector_to_array(to_tsvector('pg_catalog.simple', $2)) AS terms
       )
       SELECT ${summaryColumns}
       FROM "Note" CROSS JOIN search
       WHERE "userId"=$1 AND "deletedAt" IS NULL
         AND to_tsvector('pg_catalog.simple', "title" || ' ' || "body") @@ search.query
       ORDER BY (to_tsvector('pg_catalog.simple', "title") @@ search.query) DESC,
         (tsvector_to_array(to_tsvector('pg_catalog.simple', "title")) && search.terms) DESC,
         ts_rank(
           setweight(to_tsvector('pg_catalog.simple', "title"), 'A') ||
           setweight(to_tsvector('pg_catalog.simple', "body"), 'D'),
           search.query
         ) DESC,
         "updatedAt" DESC, "id" DESC
       LIMIT $3`,
      [owner, q, limit + 1],
    );
    return {
      data: {
        items: rows.slice(0, limit).map(summary),
        hasMore: rows.length > limit,
      },
    };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async detail(@Req() request: IncomingMessage, @Param("id") id: string) {
    const owner = await this.owner(request);
    return { data: note(await activeRow(this.pool, [owner, routeId(id)])) };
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
    const input = noteCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, title, body: contents } = input.data;
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([title, contents]))
      .digest("hex");
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const created = await client.query<NoteRow>(
        `INSERT INTO "Note" ("userId", "id", "title", "body", "creationFingerprint")
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING ${noteColumns}`,
        [...key, title, contents, fingerprint],
      );
      if (created.rows[0]) {
        await insertRevision(client, key, created.rows[0], null);
        return { data: note(created.rows[0]) };
      }
      const existing = await activeRow(client, key);
      if (existing.creationFingerprint !== fingerprint) {
        throw authError(409, "CREATION_CONFLICT", "This ID is already in use.");
      }
      response.statusCode = 200;
      return { data: note(existing) };
    });
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async update(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const owner = await this.owner(request, true);
    requireJson(request);
    const key: Key = [owner, routeId(id)];
    const version = readVersion(request);
    const patch = noteUpdateSchema.safeParse(body);
    if (!patch.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      const current = await activeRow(client, key, "FOR UPDATE");
      verifyVersion(current.version, version);
      return {
        data: await saveRevision(
          client,
          key,
          { ...current, ...patch.data },
          null,
        ),
      };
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
    const key: Key = [owner, routeId(id)];
    const version = readVersion(request);
    await transaction(this.pool, async (client) => {
      const { rows } = await client.query<
        Pick<NoteRow, "version" | "deletedAt">
      >(
        'SELECT "version", "deletedAt" FROM "Note" WHERE "userId"=$1 AND "id"=$2 FOR UPDATE',
        key,
      );
      const existing = rows[0];
      if (!existing) throw missing();
      if (existing.deletedAt) {
        if (BigInt(existing.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      verifyVersion(existing.version, version);
      await attachmentFixtureStore.removeForNote(client, key);
      await client.query(
        `UPDATE "Note" SET "deletedAt"=CURRENT_TIMESTAMP, "updatedAt"=CURRENT_TIMESTAMP, "version"="version"+1
         WHERE "userId"=$1 AND "id"=$2`,
        key,
      );
    });
  }

  @Get(":id/versions")
  @Header("Cache-Control", "no-store")
  async versions(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: NoteHistory }> {
    const owner = await this.owner(request);
    const key: Key = [owner, routeId(id)];
    const { limit, cursor } = pageInputs(raw, 10, 20);
    const before = noteVersionSchema.optional().safeParse(cursor);
    if (!before.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      await activeRow(client, key, "FOR SHARE");
      const { rows } = await client.query<RevisionRow>(
        `SELECT ${revisionColumns} FROM "NoteRevision"
         WHERE "userId"=$1 AND "noteId"=$2 AND ($3::bigint IS NULL OR "version" < $3::bigint)
         ORDER BY "version" DESC LIMIT $4`,
        [...key, before.data ?? null, limit + 1],
      );
      const items = rows
        .slice(0, limit)
        .map((row) => ({ ...row, savedAt: row.savedAt.toISOString() }));
      return {
        data: {
          items,
          nextCursor:
            rows.length > limit ? (items.at(-1)?.version ?? null) : null,
        },
      };
    });
  }

  @Post(":id/versions/:version/restore")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async restore(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Param("version") source: string,
  ) {
    const owner = await this.owner(request, true);
    const key: Key = [owner, routeId(id)];
    const version = readVersion(request);
    const revision = noteVersionSchema.safeParse(source);
    if (!revision.success) throw missing(true);
    return transaction(this.pool, async (client) => {
      const current = await activeRow(client, key, "FOR UPDATE");
      verifyVersion(current.version, version);
      if (revision.data === current.version) {
        throw authError(
          409,
          "REVISION_CURRENT",
          "This is the current revision.",
        );
      }
      if (BigInt(revision.data) > BigInt(current.version)) throw missing(true);
      const { rows } = await client.query<Pick<RevisionRow, "title" | "body">>(
        'SELECT "title", "body" FROM "NoteRevision" WHERE "userId"=$1 AND "noteId"=$2 AND "version"=$3',
        [...key, revision.data],
      );
      if (!rows[0]) throw missing(true);
      return { data: await saveRevision(client, key, rows[0], revision.data) };
    });
  }
}
