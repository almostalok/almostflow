import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  SEND_APPROVAL_TTL_MINUTES,
  SIMULATED_SEND_SCOPE,
  emailSendConsentChangeSchema,
  type EmailDraft,
  type EmailDraftDelivery,
  type EmailSendApproval,
  type EmailSendConsent,
  type EmailSendReceipt,
} from "@almostflow/contracts/communications";
import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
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

export const SIMULATED_DELIVERY = Symbol("SIMULATED_DELIVERY");
type DeliveryInput = Pick<EmailDraft, "recipients" | "subject" | "body">;
interface DeliveryFixture {
  accepts(draft: DeliveryInput): boolean;
}

export function createDeliveryFixture(
  env: NodeJS.ProcessEnv,
): DeliveryFixture | null {
  const host = env.HOST ?? "127.0.0.1";
  const loopback = ["127.0.0.1", "::1", "localhost"].includes(host);
  const local = [undefined, "development", "test"].includes(env.NODE_ENV);
  const state = env.GMAIL_SEND_FIXTURE;
  if (!local || !loopback || (state !== "ON" && state !== "FAIL")) return null;
  return { accepts: () => state === "ON" };
}

type ConsentRow = { version: string; grantedAt: Date | null };
type DraftRow = DeliveryInput & { version: string };
type ApprovalRow = {
  draftVersion: string;
  consentVersion: string;
  approvedAt: Date;
  expiresAt: Date;
  receiptId: string | null;
  deliveredAt: Date | null;
};
type DraftKey = [owner: string, draftId: string];
const consentFields = '"version","grantedAt"';
const approvalFields =
  '"draftVersion","consentVersion","approvedAt","expiresAt","receiptId","deliveredAt"';

function consentView(
  row: ConsentRow | undefined,
  available: boolean,
): EmailSendConsent {
  return {
    available,
    version: row?.version ?? "0",
    consent: row?.grantedAt
      ? { scope: SIMULATED_SEND_SCOPE, grantedAt: row.grantedAt.toISOString() }
      : null,
  };
}
function approvalView(row: ApprovalRow): EmailSendApproval {
  return {
    draftVersion: row.draftVersion,
    approvedAt: row.approvedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}
function receiptView(row: ApprovalRow | undefined): EmailSendReceipt | null {
  if (!row?.receiptId || !row.deliveredAt) return null;
  return {
    id: row.receiptId,
    draftVersion: row.draftVersion,
    deliveredAt: row.deliveredAt.toISOString(),
    mode: "SIMULATED",
  };
}
function missingDraft() {
  return authError(404, "NOT_FOUND", "Email draft not found.");
}
function keyFor(owner: string, draftId: string): DraftKey {
  if (!validSessionId(draftId)) throw missingDraft();
  return [owner, draftId];
}
function unavailable() {
  return authError(
    503,
    "SEND_UNAVAILABLE",
    "Simulated email delivery is unavailable.",
  );
}
function consentRequired() {
  return authError(
    409,
    "SEND_CONSENT_REQUIRED",
    "Grant separate simulated delivery consent first.",
  );
}
function verifyDraft(row: DraftRow, version: string) {
  if (row.version !== version) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "This draft changed. Review the latest version.",
        details: { currentVersion: row.version },
      },
      409,
    );
  }
  if (!row.recipients.length || !row.subject.trim() || !row.body.trim()) {
    throw authError(
      409,
      "DRAFT_INCOMPLETE",
      "Add a recipient, subject, and body before approving delivery.",
    );
  }
}
async function readConsent(
  db: Pool | PoolClient,
  owner: string,
  lock: "" | "FOR SHARE" | "FOR UPDATE" = "",
) {
  const {
    rows: [row],
  } = await db.query<ConsentRow>(
    `SELECT ${consentFields} FROM "EmailSendConsent" WHERE "userId"=$1 ${lock}`,
    [owner],
  );
  return row;
}
async function readDraft(
  client: PoolClient,
  key: DraftKey,
  lock: "FOR SHARE" | "FOR UPDATE",
) {
  const {
    rows: [row],
  } = await client.query<DraftRow>(
    `SELECT "version","recipients","subject","body"
     FROM "EmailDraft" WHERE "userId"=$1 AND "id"=$2 AND "deletedAt" IS NULL ${lock}`,
    key,
  );
  if (!row) throw missingDraft();
  return row;
}
async function readApproval(
  client: PoolClient,
  key: DraftKey,
  version: string,
) {
  const {
    rows: [row],
  } = await client.query<ApprovalRow>(
    `SELECT ${approvalFields} FROM "EmailDraftSendApproval"
     WHERE "userId"=$1 AND "draftId"=$2 AND "draftVersion"=$3`,
    [...key, version],
  );
  return row;
}
async function databaseNow(client: PoolClient) {
  const {
    rows: [{ now }],
  } = await client.query<{ now: Date }>(
    "SELECT date_trunc('milliseconds',clock_timestamp()) AS now",
  );
  return now;
}

@Controller("v1/communications")
export class SimulatedEmailDeliveryController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(SIMULATED_DELIVERY)
    private readonly fixture: DeliveryFixture | null,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async owner(request: IncomingMessage, mutation = false) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    return user.id;
  }

  @Get("send/consent")
  @Header("Cache-Control", "no-store")
  async getConsent(
    @Req() request: IncomingMessage,
  ): Promise<{ data: EmailSendConsent }> {
    const owner = await this.owner(request);
    return {
      data: consentView(
        await readConsent(this.pool, owner),
        this.fixture !== null,
      ),
    };
  }

  @Put("send/consent")
  @Header("Cache-Control", "no-store")
  async changeConsent(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
  ): Promise<{ data: EmailSendConsent }> {
    const owner = await this.owner(request, true);
    requireJson(request);
    const input = emailSendConsentChangeSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const grant = input.data.scope !== null;
    const available = this.fixture !== null;
    if (grant && !available) throw unavailable();

    return transaction(this.pool, async (client) => {
      await client.query(
        'INSERT INTO "EmailSendConsent" ("userId") VALUES ($1) ON CONFLICT DO NOTHING',
        [owner],
      );
      const current = await readConsent(client, owner, "FOR UPDATE");
      const granted = current.grantedAt !== null;
      if (current.version !== input.data.version) {
        if (
          grant === granted &&
          BigInt(input.data.version) + 1n === BigInt(current.version)
        ) {
          return { data: consentView(current, available) };
        }
        throw authError(
          409,
          "SEND_CONSENT_CONFLICT",
          "Delivery consent changed. Reload before trying again.",
        );
      }
      if (grant === granted) return { data: consentView(current, available) };
      const {
        rows: [saved],
      } = await client.query<ConsentRow>(
        `UPDATE "EmailSendConsent" SET "version"="version"+1,
         "grantedAt"=CASE WHEN $2 THEN clock_timestamp() ELSE NULL END
         WHERE "userId"=$1 RETURNING ${consentFields}`,
        [owner, grant],
      );
      return { data: consentView(saved, available) };
    });
  }

  @Get("drafts/:id/delivery")
  @Header("Cache-Control", "no-store")
  async status(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<{ data: EmailDraftDelivery }> {
    const owner = await this.owner(request);
    const key = keyFor(owner, id);
    return transaction(this.pool, async (client) => {
      const consent = await readConsent(client, owner, "FOR SHARE");
      const draft = await readDraft(client, key, "FOR SHARE");
      const approved = await readApproval(client, key, draft.version);
      const status = consentView(consent, this.fixture !== null);
      const receipt = receiptView(approved);
      const applicable =
        status.available &&
        status.consent &&
        approved &&
        approved.consentVersion === consent.version &&
        !receipt &&
        approved.expiresAt > (await databaseNow(client));
      return {
        data: {
          ...status,
          draftVersion: draft.version,
          approval: applicable ? approvalView(approved) : null,
          receipt,
        },
      };
    });
  }

  @Post("drafts/:id/delivery/approve")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async approve(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<{ data: EmailSendApproval }> {
    const owner = await this.owner(request, true);
    const key = keyFor(owner, id);
    const version = readVersion(request);
    return transaction(this.pool, async (client) => {
      const consent = await readConsent(client, owner, "FOR SHARE");
      const draft = await readDraft(client, key, "FOR UPDATE");
      verifyDraft(draft, version);
      if (!this.fixture) throw unavailable();
      if (!consent?.grantedAt) throw consentRequired();

      const current = await readApproval(client, key, version);
      const now = await databaseNow(client);
      if (
        current &&
        (current.receiptId ||
          (current.consentVersion === consent.version &&
            now < current.expiresAt))
      ) {
        return { data: approvalView(current) };
      }
      const expiresAt = new Date(
        now.getTime() + SEND_APPROVAL_TTL_MINUTES * 60_000,
      );
      const {
        rows: [approved],
      } = await client.query<ApprovalRow>(
        `INSERT INTO "EmailDraftSendApproval" ("userId","draftId","draftVersion","consentVersion","approvedAt","expiresAt")
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT ("userId","draftId","draftVersion") DO UPDATE
           SET "consentVersion"=EXCLUDED."consentVersion", "approvedAt"=EXCLUDED."approvedAt", "expiresAt"=EXCLUDED."expiresAt"
         RETURNING ${approvalFields}`,
        [...key, version, consent.version, now, expiresAt],
      );
      return { data: approvalView(approved) };
    });
  }

  @Post("drafts/:id/delivery/send")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async send(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<{ data: EmailSendReceipt }> {
    const owner = await this.owner(request, true);
    const key = keyFor(owner, id);
    const version = readVersion(request);
    return transaction(this.pool, async (client) => {
      const consent = await readConsent(client, owner, "FOR SHARE");
      const draft = await readDraft(client, key, "FOR UPDATE");
      const current = await readApproval(client, key, version);
      const existing = receiptView(current);
      if (existing) return { data: existing };
      verifyDraft(draft, version);
      if (!this.fixture) throw unavailable();
      if (!consent?.grantedAt) throw consentRequired();
      if (!current || current.consentVersion !== consent.version) {
        throw authError(
          409,
          "SEND_APPROVAL_REQUIRED",
          "Approve this exact draft version before delivery.",
        );
      }

      const now = await databaseNow(client);
      if (now >= current.expiresAt) {
        throw authError(
          409,
          "SEND_APPROVAL_EXPIRED",
          "Delivery approval expired. Review and approve the draft again.",
        );
      }
      if (!this.fixture.accepts(draft)) {
        throw authError(
          502,
          "SIMULATED_SEND_FAILED",
          "The delivery fixture rejected this attempt. The draft can be retried.",
        );
      }
      const {
        rows: [confirmed],
      } = await client.query<ApprovalRow>(
        `UPDATE "EmailDraftSendApproval" SET "receiptId"=$4,"deliveredAt"=$5
         WHERE "userId"=$1 AND "draftId"=$2 AND "draftVersion"=$3 RETURNING ${approvalFields}`,
        [...key, version, randomUUID(), now],
      );
      const receipt = receiptView(confirmed);
      if (!receipt)
        throw new Error("Simulated delivery receipt was not recorded.");
      return { data: receipt };
    });
  }
}
