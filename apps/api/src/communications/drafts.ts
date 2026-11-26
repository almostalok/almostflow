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
  emailDraftCreateSchema,
  emailDraftUpdateSchema,
  type EmailDraft,
  type EmailDraftsPage,
  type EmailDraftSummary,
} from "@almostflow/contracts/communications";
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
import {
  readVersion,
  requireExpectedOwner,
  requireJson,
} from "../execution/controller.js";
import { listCursor, pageInputs } from "../knowledge/notes.js";

type Key = [owner: string, draftId: string];
type SummaryRow = Omit<EmailDraftSummary, "createdAt" | "updatedAt"> & {
  createdAt: Date;
  updatedAt: Date;
};
type DraftRow = SummaryRow & {
  body: string;
  creationFingerprint: string | null;
  deletedAt: Date | null;
};
const summaryColumns =
  '"id","recipients","subject","version","createdAt","updatedAt"';
const draftColumns =
  summaryColumns + ',"body","creationFingerprint","deletedAt"';

function summary({
  id,
  recipients,
  subject,
  version,
  createdAt,
  updatedAt,
}: SummaryRow): EmailDraftSummary {
  return {
    id,
    recipients,
    subject,
    version,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}
function record(row: DraftRow): EmailDraft {
  return { ...summary(row), body: row.body };
}
function missing() {
  return authError(404, "NOT_FOUND", "Email draft not found.");
}
function draftKey(owner: string, id: string): Key {
  if (!validSessionId(id)) throw missing();
  return [owner, id];
}
function verifyVersion(currentVersion: string, expected: string) {
  if (currentVersion !== expected) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "This draft was updated. Reload before saving.",
        details: { currentVersion },
      },
      409,
    );
  }
}
async function readRow(
  db: Pool | PoolClient,
  key: Key,
  lock: "" | "FOR SHARE" | "FOR UPDATE" = "",
) {
  const {
    rows: [row],
  } = await db.query<DraftRow>(
    `SELECT ${draftColumns} FROM "EmailDraft" WHERE "userId"=$1 AND "id"=$2 ${lock}`,
    key,
  );
  if (!row) throw missing();
  return row;
}

@Controller("v1/communications/drafts")
export class EmailDraftController {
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
  ): Promise<{ data: EmailDraftsPage }> {
    const owner = await this.owner(request);
    const { limit, cursor } = pageInputs(raw, 50, 50);
    const [updatedAt, id] = listCursor(cursor);
    const { rows } = await this.pool.query<SummaryRow>(
      `SELECT ${summaryColumns} FROM "EmailDraft" WHERE "userId"=$1 AND "deletedAt" IS NULL
       AND ($2::timestamptz IS NULL OR ("updatedAt","id") < ($2::timestamptz,$3::uuid))
       ORDER BY "updatedAt" DESC,"id" DESC LIMIT $4`,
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

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async detail(@Req() request: IncomingMessage, @Param("id") id: string) {
    const key = draftKey(await this.owner(request), id);
    const row = await readRow(this.pool, key);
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
    const input = emailDraftCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, recipients, subject, body: contents } = input.data;
    const key: Key = [owner, id];
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([recipients, subject, contents]))
      .digest("hex");
    return transaction(this.pool, async (client) => {
      const {
        rows: [created],
      } = await client.query<DraftRow>(
        `INSERT INTO "EmailDraft" ("userId","id","recipients","subject","body","creationFingerprint")
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING ${draftColumns}`,
        [...key, recipients, subject, contents, fingerprint],
      );
      if (created) return { data: record(created) };
      const existing = await readRow(client, key, "FOR SHARE");
      if (existing.deletedAt) throw missing();
      if (existing.creationFingerprint !== fingerprint) {
        throw authError(
          409,
          "CREATION_CONFLICT",
          "This draft ID is already in use.",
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
    const key = draftKey(await this.owner(request, true), id);
    requireJson(request);
    const version = readVersion(request);
    const patch = emailDraftUpdateSchema.safeParse(body);
    if (!patch.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      const current = await readRow(client, key, "FOR UPDATE");
      if (current.deletedAt) throw missing();
      verifyVersion(current.version, version);
      const {
        recipients,
        subject,
        body: contents,
      } = { ...current, ...patch.data };
      const {
        rows: [updated],
      } = await client.query<DraftRow>(
        `UPDATE "EmailDraft" SET "recipients"=$3,"subject"=$4,"body"=$5,
         "version"="version"+1,"updatedAt"=clock_timestamp()
         WHERE "userId"=$1 AND "id"=$2 RETURNING ${draftColumns}`,
        [...key, recipients, subject, contents],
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
    const key = draftKey(await this.owner(request, true), id);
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
         "version"="version"+1 WHERE "userId"=$1 AND "draftId"=$2 AND "deletedAt" IS NULL`,
        key,
      );
      await client.query(
        `UPDATE "EmailDraft" SET "deletedAt"=statement_timestamp(),"updatedAt"=statement_timestamp(),
         "version"="version"+1,"recipients"=ARRAY[]::text[],"subject"='',"body"='',"creationFingerprint"=NULL
         WHERE "userId"=$1 AND "id"=$2`,
        key,
      );
    });
  }
}
