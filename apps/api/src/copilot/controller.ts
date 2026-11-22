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
  COPILOT_MAX_TURNS,
  copilotConversationCreateSchema,
  copilotReplySchema,
  copilotTurnCreateSchema,
  type CopilotConversation,
  type CopilotConversationsPage,
  type CopilotConversationSummary,
  type CopilotTurn,
} from "@almostflow/contracts/copilot";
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
import { listCursor, pageInputs } from "../knowledge/notes.js";
import { COPILOT_PROVIDER, type CopilotProvider } from "./provider.js";

type ConversationRow = Omit<
  CopilotConversationSummary,
  "createdAt" | "updatedAt"
> & {
  createdAt: Date;
  updatedAt: Date;
};
type TurnRow = Omit<CopilotTurn, "createdAt"> & { createdAt: Date };
type ConversationKey = [owner: string, id: string];
const conversationColumns = '"id","title","createdAt","updatedAt"';
const turnColumns = '"id","prompt","reply","position","createdAt"';

function summary({
  id,
  title,
  createdAt,
  updatedAt,
}: ConversationRow): CopilotConversationSummary {
  return {
    id,
    title,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}
function turn(row: TurnRow): CopilotTurn {
  return { ...row, createdAt: row.createdAt.toISOString() };
}
function missing() {
  return authError(404, "NOT_FOUND", "Conversation not found.");
}
function creationConflict() {
  return authError(409, "CREATION_CONFLICT", "This ID is already in use.");
}
function providerUnavailable() {
  return authError(
    503,
    "COPILOT_PROVIDER_UNAVAILABLE",
    "Copilot could not reply. Try again when the provider is available.",
  );
}
function conversationKey(owner: string, id: string): ConversationKey {
  if (!validSessionId(id)) throw missing();
  return [owner, id.toLowerCase()];
}
async function readConversation(
  client: PoolClient,
  key: ConversationKey,
  lock: "FOR SHARE" | "FOR UPDATE",
) {
  const { rows } = await client.query<ConversationRow>(
    `SELECT ${conversationColumns} FROM "CopilotConversation" WHERE "userId"=$1 AND "id"=$2 ${lock}`,
    key,
  );
  if (!rows[0]) throw missing();
  return rows[0];
}

@Controller("v1/copilot/conversations")
export class CopilotController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(COPILOT_PROVIDER) private readonly provider: CopilotProvider | null,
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
  ): Promise<{ data: CopilotConversationsPage }> {
    const owner = await this.owner(request);
    const { limit, cursor } = pageInputs(raw, 50, 50);
    const [updatedAt, id] = listCursor(cursor);
    const { rows } = await this.pool.query<ConversationRow>(
      `SELECT ${conversationColumns} FROM "CopilotConversation" WHERE "userId"=$1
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

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<{ data: CopilotConversationSummary }> {
    const owner = await this.owner(request, true);
    requireJson(request);
    const input = copilotConversationCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, title } = input.data;
    const key: ConversationKey = [owner, id];
    return transaction(this.pool, async (client) => {
      const { rows } = await client.query<ConversationRow>(
        `INSERT INTO "CopilotConversation" ("userId","id","title") VALUES ($1,$2,$3)
         ON CONFLICT DO NOTHING RETURNING ${conversationColumns}`,
        [...key, title],
      );
      if (rows[0]) return { data: summary(rows[0]) };
      const existing = await readConversation(client, key, "FOR SHARE");
      if (existing.title !== title) throw creationConflict();
      response.statusCode = 200;
      return { data: summary(existing) };
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async detail(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<{ data: CopilotConversation }> {
    const key = conversationKey(await this.owner(request), id);
    return transaction(this.pool, async (client) => {
      const conversation = await readConversation(client, key, "FOR SHARE");
      const { rows } = await client.query<TurnRow>(
        `SELECT ${turnColumns} FROM "CopilotTurn" WHERE "userId"=$1 AND "conversationId"=$2 ORDER BY "position"`,
        key,
      );
      return {
        data: {
          ...summary(conversation),
          turns: rows.map(turn),
          providerAvailable: this.provider !== null,
        },
      };
    });
  }

  @Post(":id/turns")
  @HttpCode(201)
  @Header("Cache-Control", "no-store")
  async submit(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<{ data: CopilotTurn }> {
    const key = conversationKey(await this.owner(request, true), id);
    requireJson(request);
    const input = copilotTurnCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      await readConversation(client, key, "FOR UPDATE");
      const { id, prompt } = input.data;
      const {
        rows: [existing],
      } = await client.query<TurnRow>(
        `SELECT ${turnColumns} FROM "CopilotTurn" WHERE "userId"=$1 AND "conversationId"=$2 AND "id"=$3`,
        [...key, id],
      );
      if (existing) {
        if (existing.prompt !== prompt) throw creationConflict();
        response.statusCode = 200;
        return { data: turn(existing) };
      }
      const {
        rows: [{ position }],
      } = await client.query<{ position: number }>(
        'SELECT COALESCE(MAX("position"),0)+1 AS position FROM "CopilotTurn" WHERE "userId"=$1 AND "conversationId"=$2',
        key,
      );
      if (position > COPILOT_MAX_TURNS)
        throw authError(
          409,
          "TURN_LIMIT",
          "This conversation is full. Start a new conversation.",
        );
      if (!this.provider) throw providerUnavailable();
      let answer: unknown;
      try {
        answer = await this.provider.reply(prompt);
      } catch {
        throw providerUnavailable();
      }
      const reply = copilotReplySchema.safeParse(answer);
      if (!reply.success) throw providerUnavailable();
      const {
        rows: [saved],
      } = await client.query<TurnRow>(
        `INSERT INTO "CopilotTurn" ("userId","conversationId","id","position","prompt","reply")
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${turnColumns}`,
        [...key, id, position, prompt, reply.data],
      );
      await client.query(
        'UPDATE "CopilotConversation" SET "updatedAt"=statement_timestamp() WHERE "userId"=$1 AND "id"=$2',
        key,
      );
      return { data: turn(saved) };
    });
  }
}
