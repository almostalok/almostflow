import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Put,
  Req,
  Res,
  StreamableFile,
} from "@nestjs/common";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_PER_NOTE,
  attachmentFileNameSchema,
  attachmentMediaTypeSchema,
  type AttachmentRecord,
} from "@almostflow/contracts/knowledge";
import { createHash } from "node:crypto";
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
import { requireExpectedOwner } from "../execution/controller.js";
import {
  ATTACHMENT_FIXTURE_ENABLED,
  attachmentFixtureStore,
} from "./attachment-fixture.js";

type NoteKey = [string, string];
type AttachmentKey = [...NoteKey, string];
type AttachmentRow = Omit<AttachmentRecord, "createdAt"> & {
  createdAt: Date;
  deletedAt: Date | null;
  sha256: string;
};
const columns =
  '"id","fileName","mediaType","sizeBytes","createdAt","deletedAt","sha256"';
const fileSignatures: Record<AttachmentRecord["mediaType"], Buffer> = {
  "image/png": Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  "image/jpeg": Buffer.from([255, 216, 255]),
  "application/pdf": Buffer.from("%PDF-"),
};

function missing() {
  return authError(404, "NOT_FOUND", "Note or attachment not found.");
}

function sizeLimit() {
  return authError(
    413,
    "ATTACHMENT_TOO_LARGE",
    "Choose a file no larger than 5 MiB.",
  );
}

function unsupported() {
  return authError(
    415,
    "UNSUPPORTED_ATTACHMENT",
    "Choose a PNG, JPEG, or PDF file.",
  );
}

function noteKey(owner: string, id: string): NoteKey {
  if (!validSessionId(id)) throw missing();
  return [owner, id.toLowerCase()];
}

function attachmentKey(note: NoteKey, id: string): AttachmentKey {
  if (!validSessionId(id)) throw missing();
  return [...note, id.toLowerCase()];
}

async function requireNote(client: PoolClient, key: NoteKey, write = false) {
  const result = await client.query(
    `SELECT 1 FROM "Note" WHERE "userId"=$1 AND "id"=$2 AND "deletedAt" IS NULL
     ${write ? "FOR UPDATE" : "FOR SHARE"}`,
    key,
  );
  if (!result.rowCount) throw missing();
}

async function lookup(client: PoolClient, key: AttachmentKey) {
  const { rows } = await client.query<AttachmentRow>(
    `SELECT ${columns} FROM "NoteAttachment" WHERE "userId"=$1 AND "noteId"=$2 AND "id"=$3`,
    key,
  );
  return rows[0];
}

function record({
  id,
  fileName,
  mediaType,
  sizeBytes,
  createdAt,
}: AttachmentRow): AttachmentRecord {
  return {
    id,
    fileName,
    mediaType,
    sizeBytes,
    createdAt: createdAt.toISOString(),
  };
}

function readFileName(value: string | string[] | undefined) {
  if (typeof value !== "string" || value.length > 1920) throw invalidRequest();
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throw invalidRequest();
  }
  const input = attachmentFileNameSchema.safeParse(decoded);
  if (!input.success) throw invalidRequest();
  return input.data;
}

async function readFile(
  request: IncomingMessage,
  mediaType: AttachmentRecord["mediaType"],
) {
  const length = Number(request.headers["content-length"]);
  if (length > ATTACHMENT_MAX_BYTES) throw sizeLimit();
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request.iterator({
    destroyOnReturn: false,
  }) as AsyncIterable<Buffer>) {
    total += chunk.length;
    if (total > ATTACHMENT_MAX_BYTES) {
      request.resume();
      throw sizeLimit();
    }
    chunks.push(chunk);
  }
  const content = Buffer.concat(chunks, total);
  const signature = fileSignatures[mediaType];
  if (
    content.length <= signature.length ||
    !content.subarray(0, signature.length).equals(signature)
  ) {
    throw unsupported();
  }
  return content;
}

function downloadName(fileName: string) {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (value) => "%" + value.charCodeAt(0).toString(16).toUpperCase(),
  );
  return "attachment; filename=\"download\"; filename*=UTF-8''" + encoded;
}

@Controller("v1/notes/:noteId/attachments")
export class AttachmentController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    @Inject(ATTACHMENT_FIXTURE_ENABLED)
    private readonly fixtureEnabled: boolean,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async owner(request: IncomingMessage, mutation = false) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    if (!this.fixtureEnabled) {
      throw authError(
        503,
        "ATTACHMENTS_UNAVAILABLE",
        "Attachment storage is unavailable.",
      );
    }
    return user.id;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Req() request: IncomingMessage, @Param("noteId") noteId: string) {
    const key = noteKey(await this.owner(request), noteId);
    return transaction(this.pool, async (client) => {
      await requireNote(client, key);
      const { rows } = await client.query<AttachmentRow>(
        `SELECT ${columns} FROM "NoteAttachment" WHERE "userId"=$1 AND "noteId"=$2
         AND "deletedAt" IS NULL ORDER BY "createdAt" DESC,"id" DESC`,
        key,
      );
      return { data: { items: rows.map(record) } };
    });
  }

  @Put(":id")
  @HttpCode(201)
  @Header("Cache-Control", "no-store")
  async upload(
    @Req() request: IncomingMessage,
    @Param("noteId") noteId: string,
    @Param("id") id: string,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const key = noteKey(await this.owner(request, true), noteId);
    const item = attachmentKey(key, id);
    const mediaType = attachmentMediaTypeSchema.safeParse(
      request.headers["content-type"],
    );
    const encoding = request.headers["content-encoding"];
    if (!mediaType.success || (encoding && encoding !== "identity"))
      throw unsupported();
    const fileName = readFileName(request.headers["x-file-name"]);
    const content = await readFile(request, mediaType.data);
    const sha256 = createHash("sha256").update(content).digest("hex");
    return transaction(this.pool, async (client) => {
      await requireNote(client, key, true);
      const existing = await lookup(client, item);
      if (existing) {
        if (existing.deletedAt) throw missing();
        if (
          existing.sha256 !== sha256 ||
          existing.sizeBytes !== content.length ||
          existing.fileName !== fileName ||
          existing.mediaType !== mediaType.data
        ) {
          throw authError(
            409,
            "CREATION_CONFLICT",
            "This attachment ID is already in use.",
          );
        }
        response.statusCode = 200;
        return { data: record(existing) };
      }
      const { rows: counts } = await client.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM "NoteAttachment" WHERE "userId"=$1 AND "noteId"=$2 AND "deletedAt" IS NULL',
        key,
      );
      if (counts[0].count >= ATTACHMENT_MAX_PER_NOTE) {
        throw authError(
          409,
          "ATTACHMENT_LIMIT",
          "This note already has 20 attachments.",
        );
      }
      const { rows } = await client.query<AttachmentRow>(
        `INSERT INTO "NoteAttachment" ("userId","noteId","id","fileName","mediaType","sizeBytes","sha256")
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${columns}`,
        [...item, fileName, mediaType.data, content.length, sha256],
      );
      await attachmentFixtureStore.write(client, item, content);
      return { data: record(rows[0]) };
    });
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Content-Security-Policy", "sandbox")
  async download(
    @Req() request: IncomingMessage,
    @Param("noteId") noteId: string,
    @Param("id") id: string,
  ) {
    const key = noteKey(await this.owner(request), noteId);
    const item = attachmentKey(key, id);
    return transaction(this.pool, async (client) => {
      await requireNote(client, key);
      const row = await lookup(client, item);
      if (!row || row.deletedAt) throw missing();
      const content = await attachmentFixtureStore.read(client, item);
      if (!content) throw missing();
      return new StreamableFile(content, {
        type: row.mediaType,
        disposition: downloadName(row.fileName),
        length: row.sizeBytes,
      });
    });
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(
    @Req() request: IncomingMessage,
    @Param("noteId") noteId: string,
    @Param("id") id: string,
  ) {
    const key = noteKey(await this.owner(request, true), noteId);
    const item = attachmentKey(key, id);
    await transaction(this.pool, async (client) => {
      await requireNote(client, key, true);
      const row = await lookup(client, item);
      if (!row) throw missing();
      if (row.deletedAt) return;
      await attachmentFixtureStore.remove(client, item);
      await client.query(
        'UPDATE "NoteAttachment" SET "deletedAt"=CURRENT_TIMESTAMP WHERE "userId"=$1 AND "noteId"=$2 AND "id"=$3',
        item,
      );
    });
  }
}
