import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  GMAIL_METADATA_MAX_THREADS,
  GMAIL_METADATA_SCOPE,
  gmailMetadataConsentChangeSchema,
  gmailThreadsSchema,
  type GmailMetadataMailbox,
  type GmailThreadMetadata,
} from "@almostflow/contracts/communications";
import type { IncomingMessage } from "node:http";
import type { Pool, PoolClient } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import { authError, invalidRequest, type AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { requireExpectedOwner, requireJson } from "../execution/controller.js";
import {
  GMAIL_METADATA_ADAPTER,
  type GmailMetadataAdapter,
} from "./gmail-fixture.js";

type ConsentRow = {
  version: string;
  grantedAt: Date | null;
  lastRefreshedAt: Date | null;
};
const consentColumns = '"version","grantedAt","lastRefreshedAt"';

function unavailable() {
  return authError(
    503,
    "GMAIL_UNAVAILABLE",
    "The Gmail metadata preview is unavailable.",
  );
}

async function readConsent(
  client: PoolClient,
  owner: string,
  lock: "FOR SHARE" | "FOR UPDATE",
) {
  const {
    rows: [row],
  } = await client.query<ConsentRow>(
    `SELECT ${consentColumns} FROM "GmailMetadataConsent" WHERE "userId"=$1 ${lock}`,
    [owner],
  );
  return row;
}

async function mailbox(
  client: PoolClient,
  owner: string,
  row: ConsentRow | undefined,
  available: boolean,
): Promise<{ data: GmailMetadataMailbox }> {
  const consent = row?.grantedAt
    ? ({
        scope: GMAIL_METADATA_SCOPE,
        grantedAt: row.grantedAt.toISOString(),
      } as const)
    : null;
  const visible = available && consent !== null;
  const threads = visible
    ? (
        await client.query<
          Omit<GmailThreadMetadata, "receivedAt"> & { receivedAt: Date }
        >(
          `SELECT "threadId","subject","sender","receivedAt","messageCount","unread"
         FROM "GmailMetadataThread" WHERE "userId"=$1 ORDER BY "receivedAt" DESC,"threadId" ASC LIMIT $2`,
          [owner, GMAIL_METADATA_MAX_THREADS],
        )
      ).rows.map((thread) => ({
        ...thread,
        receivedAt: thread.receivedAt.toISOString(),
      }))
    : [];
  return {
    data: {
      available,
      version: row?.version ?? "0",
      consent,
      threads,
      lastRefreshedAt: visible
        ? (row?.lastRefreshedAt?.toISOString() ?? null)
        : null,
    },
  };
}

async function removeThreads(client: PoolClient, owner: string) {
  await client.query('DELETE FROM "GmailMetadataThread" WHERE "userId"=$1', [
    owner,
  ]);
}

@Controller("v1/communications/gmail")
export class GmailMetadataController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(GMAIL_METADATA_ADAPTER)
    private readonly adapter: GmailMetadataAdapter | null,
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
  async status(@Req() request: IncomingMessage) {
    const owner = await this.owner(request);
    return transaction(this.pool, async (client) => {
      const row = await readConsent(client, owner, "FOR SHARE");
      return mailbox(client, owner, row, this.adapter !== null);
    });
  }

  @Put("consent")
  @Header("Cache-Control", "no-store")
  async consent(@Req() request: IncomingMessage, @Body() body: unknown) {
    const owner = await this.owner(request, true);
    requireJson(request);
    const input = gmailMetadataConsentChangeSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const grant = input.data.scope === GMAIL_METADATA_SCOPE;
    const available = this.adapter !== null;
    if (grant && !available) throw unavailable();

    return transaction(this.pool, async (client) => {
      await client.query(
        'INSERT INTO "GmailMetadataConsent" ("userId") VALUES ($1) ON CONFLICT DO NOTHING',
        [owner],
      );
      const current = await readConsent(client, owner, "FOR UPDATE");
      const currentGrant = current.grantedAt !== null;
      if (current.version !== input.data.version) {
        if (
          grant === currentGrant &&
          BigInt(input.data.version) + 1n === BigInt(current.version)
        ) {
          return mailbox(client, owner, current, available);
        }
        throw authError(
          409,
          "GMAIL_CONSENT_CONFLICT",
          "Gmail consent changed. Reload before trying again.",
        );
      }
      if (grant === currentGrant)
        return mailbox(client, owner, current, available);
      if (!grant) await removeThreads(client, owner);
      const {
        rows: [saved],
      } = await client.query<ConsentRow>(
        `UPDATE "GmailMetadataConsent" SET "version"="version"+1, "lastRefreshedAt"=NULL,
         "grantedAt"=CASE WHEN $2 THEN clock_timestamp() ELSE NULL END
         WHERE "userId"=$1 RETURNING ${consentColumns}`,
        [owner, grant],
      );
      return mailbox(client, owner, saved, available);
    });
  }

  @Post("refresh")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async refresh(@Req() request: IncomingMessage) {
    const owner = await this.owner(request, true);
    const adapter = this.adapter;
    if (!adapter) throw unavailable();

    return transaction(this.pool, async (client) => {
      const current = await readConsent(client, owner, "FOR UPDATE");
      if (!current?.grantedAt) {
        throw authError(
          409,
          "GMAIL_CONSENT_REQUIRED",
          "Grant thread metadata access before refreshing.",
        );
      }
      let rawThreads: unknown;
      try {
        rawThreads = await adapter.listThreads(owner);
      } catch {
        throw authError(
          502,
          "GMAIL_REFRESH_FAILED",
          "Thread metadata could not be refreshed.",
        );
      }
      const threads = gmailThreadsSchema.safeParse(rawThreads);
      if (!threads.success)
        throw authError(
          502,
          "GMAIL_REFRESH_FAILED",
          "Thread metadata could not be refreshed.",
        );

      await removeThreads(client, owner);
      await client.query(
        `INSERT INTO "GmailMetadataThread" ("userId","threadId","subject","sender","receivedAt","messageCount","unread")
         SELECT $1,"threadId","subject","sender","receivedAt","messageCount","unread"
         FROM jsonb_to_recordset($2::jsonb) AS thread(
           "threadId" text, "subject" text, "sender" text, "receivedAt" timestamptz, "messageCount" int, "unread" boolean
         )`,
        [owner, JSON.stringify(threads.data)],
      );
      const {
        rows: [saved],
      } = await client.query<ConsentRow>(
        `UPDATE "GmailMetadataConsent" SET "lastRefreshedAt"=clock_timestamp()
         WHERE "userId"=$1 RETURNING ${consentColumns}`,
        [owner],
      );
      return mailbox(client, owner, saved, true);
    });
  }
}
