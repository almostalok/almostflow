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
  PROPOSAL_SLOT_MINUTES,
  dailyPlanProposalCreateSchema,
  type DailyPlanProposal,
  type DailyPlanProposalItem,
  type DailyPlanProposalApproval,
  type DailyPlanProposalAuditPage,
  type DailyPlanProposalReceipt,
  type DailyPlanProposalsPage,
} from "@almostflow/contracts/copilot";
import type { DailyPlanRecord } from "@almostflow/contracts/execution";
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
import {
  claimDailyPlanDraft,
  replaceDailyPlanItems,
} from "../execution/plans.js";
import { listCursor, pageInputs } from "../knowledge/notes.js";
import {
  auditReason,
  readProposalAudit,
  writeProposalAudit,
  type AuditAction,
  type ProposalKey,
} from "./proposal-audit.js";

type ProposalRow = Omit<
  DailyPlanProposal,
  "createdAt" | "expiresAt" | "basePlanApprovedAt" | "items" | "approval"
> & {
  createdAt: Date;
  expiresAt: Date;
  basePlanApprovedAt: Date | null;
};
type ApprovalRow = {
  approvedAt: Date | null;
  appliedAt: Date | null;
  appliedPlan: DailyPlanRecord | null;
};
type ProposalReadRow = ProposalRow &
  ApprovalRow & { items: DailyPlanProposalItem[] };

const fields = `p."id", to_char(p."day", 'YYYY-MM-DD') AS "day", p."timezone", p."budgetMinutes",
  p."basePlanVersion", p."basePlanApprovedAt", p."createdAt", p."expiresAt"`;
const itemsField = `COALESCE((
  SELECT jsonb_agg(jsonb_build_object(
    'taskId', i."taskId", 'title', i."title", 'taskVersion', i."taskVersion"::text,
    'plannedMinutes', i."plannedMinutes"
  ) ORDER BY i."position")
  FROM "DailyPlanProposalItem" i WHERE i."userId"=p."userId" AND i."proposalId"=p."id"
), '[]'::jsonb) AS "items"`;

const approvalFields = 'a."approvedAt", a."appliedAt", a."appliedPlan"';
const approvalJoin = `LEFT JOIN "DailyPlanProposalApproval" a
  ON a."userId"=p."userId" AND a."proposalId"=p."id"`;

function record({
  approvedAt,
  appliedAt,
  appliedPlan,
  ...row
}: ProposalReadRow): DailyPlanProposal {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    basePlanApprovedAt: row.basePlanApprovedAt?.toISOString() ?? null,
    approval: approvedAt
      ? {
          approvedAt: approvedAt.toISOString(),
          receipt:
            appliedAt && appliedPlan
              ? { appliedAt: appliedAt.toISOString(), plan: appliedPlan }
              : null,
        }
      : null,
  };
}
function missing() {
  return authError(404, "NOT_FOUND", "Proposal not found.");
}
async function readProposal(
  db: Pool | PoolClient,
  key: ProposalKey,
): Promise<DailyPlanProposal> {
  const {
    rows: [row],
  } = await db.query<ProposalReadRow>(
    `SELECT ${fields}, ${itemsField}, ${approvalFields} FROM "DailyPlanProposal" p ${approvalJoin} WHERE p."userId"=$1 AND p."id"=$2`,
    key,
  );
  if (!row) throw missing();
  return record(row);
}

async function requireProposal(
  client: PoolClient,
  key: ProposalKey,
  lock: "FOR UPDATE" | "FOR SHARE",
) {
  const result = await client.query(
    `SELECT 1 FROM "DailyPlanProposal" WHERE "userId"=$1 AND "id"=$2 ${lock}`,
    key,
  );
  if (!result.rowCount) throw missing();
}

async function auditedProposalOperation<T>(
  pool: Pool,
  key: ProposalKey,
  action: AuditAction,
  attempt: (client: PoolClient, proposal: DailyPlanProposal) => Promise<T>,
): Promise<T> {
  const outcome = await transaction(pool, async (client) => {
    await requireProposal(client, key, "FOR UPDATE");
    const proposal = await readProposal(client, key);
    await client.query("SAVEPOINT proposal_operation");
    try {
      return { ok: true as const, value: await attempt(client, proposal) };
    } catch (error) {
      const reason = auditReason(error);
      if (!reason) throw error;
      // Restore the prior plan state while keeping the proposal lock and rejection event.
      await client.query("ROLLBACK TO SAVEPOINT proposal_operation");
      await writeProposalAudit(client, key, action, reason);
      return { ok: false as const, error };
    }
  });
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}
async function eligibleAt(
  client: PoolClient,
  proposal: DailyPlanProposal,
): Promise<Date> {
  const {
    rows: [{ now }],
  } = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now");
  if (now >= new Date(proposal.expiresAt)) {
    throw authError(
      409,
      "PROPOSAL_EXPIRED",
      "This proposal has expired. Generate a new proposal.",
    );
  }
  return now;
}
function requireApplicable(proposal: DailyPlanProposal) {
  if (!proposal.items.length) {
    throw authError(
      409,
      "PROPOSAL_EMPTY",
      "This proposal does not contain any tasks.",
    );
  }
  if (
    proposal.basePlanApprovedAt ||
    proposal.basePlanVersion >= 2_147_483_647
  ) {
    throw stalePlan();
  }
}
function stalePlan() {
  return authError(
    409,
    "PROPOSAL_PLAN_STALE",
    "The target daily plan changed or is already approved.",
  );
}

async function allocate(
  client: PoolClient,
  owner: string,
  day: string,
  timezone: string,
  budgetMinutes: number,
): Promise<DailyPlanProposalItem[]> {
  const { rows } = await client.query<
    Omit<DailyPlanProposalItem, "plannedMinutes">
  >(
    `SELECT "id" AS "taskId", "title", "version" AS "taskVersion"
     FROM "Task" WHERE "userId"=$1 AND "deletedAt" IS NULL AND "status"='OPEN'
     ORDER BY CASE WHEN ("dueAt" AT TIME ZONE $3)::date <= $2 THEN 0
                   WHEN "dueAt" IS NULL THEN 1 ELSE 2 END,
       "priority" DESC, "dueAt" ASC NULLS LAST, "createdAt" ASC, "id" ASC
     LIMIT $4`,
    [owner, day, timezone, Math.ceil(budgetMinutes / PROPOSAL_SLOT_MINUTES)],
  );
  return rows.map((task, index) => ({
    ...task,
    plannedMinutes: Math.min(
      PROPOSAL_SLOT_MINUTES,
      budgetMinutes - index * PROPOSAL_SLOT_MINUTES,
    ),
  }));
}

@Controller("v1/copilot/proposals")
export class DailyPlanProposalController {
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
    return user;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Req() request: IncomingMessage,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: DailyPlanProposalsPage }> {
    const user = await this.owner(request);
    const { limit, cursor } = pageInputs(raw, 50, 50);
    const [createdAt, id] = listCursor(cursor);
    const { rows } = await this.pool.query<ProposalReadRow>(
      `SELECT ${fields}, ${itemsField}, ${approvalFields} FROM "DailyPlanProposal" p ${approvalJoin}
       WHERE p."userId"=$1 AND ($2::timestamptz IS NULL OR (p."createdAt",p."id") < ($2::timestamptz,$3::uuid))
       ORDER BY p."createdAt" DESC, p."id" DESC LIMIT $4`,
      [user.id, createdAt, id, limit + 1],
    );
    const items = rows.slice(0, limit).map(record);
    const last = items.at(-1);
    const nextCursor =
      rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
            "base64url",
          )
        : null;
    return { data: { items, nextCursor } };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async detail(@Req() request: IncomingMessage, @Param("id") id: string) {
    const user = await this.owner(request);
    if (!validSessionId(id)) throw missing();
    return { data: await readProposal(this.pool, [user.id, id]) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<{ data: DailyPlanProposal }> {
    const user = await this.owner(request, true);
    requireJson(request);
    const input = dailyPlanProposalCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, day, budgetMinutes } = input.data;
    const key: ProposalKey = [user.id, id];
    return transaction(this.pool, async (client) => {
      const {
        rows: [proposal],
      } = await client.query<ProposalRow>(
        `INSERT INTO "DailyPlanProposal" AS p
           ("userId","id","day","timezone","budgetMinutes","basePlanVersion","basePlanApprovedAt")
         SELECT $1,$2,$3,COALESCE(plan."timezone",$4),$5,COALESCE(plan."version",0),plan."approvedAt"
         FROM (VALUES (1)) AS request(n)
         LEFT JOIN "DailyPlan" plan ON plan."userId"=$1 AND plan."day"=$3
         ON CONFLICT DO NOTHING RETURNING ${fields}`,
        [...key, day, user.timezone ?? "UTC", budgetMinutes],
      );
      if (!proposal) {
        const existing = await readProposal(client, key);
        if (existing.day !== day || existing.budgetMinutes !== budgetMinutes) {
          throw authError(
            409,
            "CREATION_CONFLICT",
            "This proposal ID is already in use.",
          );
        }
        response.statusCode = 200;
        return { data: existing };
      }
      const items = await allocate(
        client,
        user.id,
        day,
        proposal.timezone,
        budgetMinutes,
      );
      if (items.length) {
        await client.query(
          `INSERT INTO "DailyPlanProposalItem" ("userId","proposalId","taskId","title","taskVersion","plannedMinutes","position")
           SELECT $1,$2,item."taskId",item.title,item.version,item.minutes,item.position
           FROM unnest($3::uuid[],$4::text[],$5::bigint[],$6::int[]) WITH ORDINALITY
             AS item("taskId",title,version,minutes,position)`,
          [
            ...key,
            items.map(({ taskId }) => taskId),
            items.map(({ title }) => title),
            items.map(({ taskVersion }) => taskVersion),
            items.map(({ plannedMinutes }) => plannedMinutes),
          ],
        );
      }
      return {
        data: record({
          ...proposal,
          items,
          approvedAt: null,
          appliedAt: null,
          appliedPlan: null,
        }),
      };
    });
  }

  @Get(":id/audit")
  @Header("Cache-Control", "no-store")
  async audit(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: DailyPlanProposalAuditPage }> {
    const user = await this.owner(request);
    if (!validSessionId(id)) throw missing();
    const { cursor, limit } = pageInputs(raw, 50, 50);
    const boundary = listCursor(cursor);
    const key: ProposalKey = [user.id, id];
    return transaction(this.pool, async (client) => {
      await requireProposal(client, key, "FOR SHARE");
      return { data: await readProposalAudit(client, key, boundary, limit) };
    });
  }

  @Post(":id/approve")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async approve(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<{ data: DailyPlanProposalApproval }> {
    const user = await this.owner(request, true);
    if (!validSessionId(id)) throw missing();
    const key: ProposalKey = [user.id, id];
    return auditedProposalOperation(
      this.pool,
      key,
      "APPROVE",
      async (client, proposal) => {
        if (proposal.approval?.receipt) return { data: proposal.approval };
        const now = await eligibleAt(client, proposal);
        if (proposal.approval) return { data: proposal.approval };
        requireApplicable(proposal);
        await client.query(
          'INSERT INTO "DailyPlanProposalApproval" ("userId","proposalId","approvedAt") VALUES ($1,$2,$3)',
          [...key, now],
        );
        await writeProposalAudit(client, key, "APPROVE", null, now);
        return { data: { approvedAt: now.toISOString(), receipt: null } };
      },
    );
  }

  @Post(":id/apply")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async apply(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<{ data: DailyPlanProposalReceipt }> {
    const user = await this.owner(request, true);
    if (!validSessionId(id)) throw missing();
    const key: ProposalKey = [user.id, id];
    return auditedProposalOperation(
      this.pool,
      key,
      "APPLY",
      async (client, proposal) => {
        if (!proposal.approval) {
          throw authError(
            409,
            "PROPOSAL_APPROVAL_REQUIRED",
            "Review and approve this proposal before applying it.",
          );
        }
        if (proposal.approval.receipt)
          return { data: proposal.approval.receipt };
        await eligibleAt(client, proposal);
        requireApplicable(proposal);

        const planKey: [string, string] = [user.id, proposal.day];
        const draft = await claimDailyPlanDraft(
          client,
          planKey,
          proposal.timezone,
          proposal.basePlanVersion,
        );
        if (!draft) throw stalePlan();
        const tasks = await client.query(
          `SELECT t."id" FROM "DailyPlanProposalItem" i
         JOIN "Task" t ON t."userId"=i."userId" AND t."id"=i."taskId"
         WHERE i."userId"=$1 AND i."proposalId"=$2 AND t."deletedAt" IS NULL
           AND t."status"='OPEN' AND t."version"=i."taskVersion"
         ORDER BY t."id" FOR SHARE OF t`,
          key,
        );
        if (tasks.rowCount !== proposal.items.length) {
          throw authError(
            409,
            "PROPOSAL_TASKS_STALE",
            "A task in the proposal changed. Generate a new proposal.",
          );
        }

        const appliedAt = await eligibleAt(client, proposal);
        const items = await replaceDailyPlanItems(
          client,
          planKey,
          proposal.items,
        );
        const plan: DailyPlanRecord = { ...draft, approvedAt: null, items };
        await client.query(
          'UPDATE "DailyPlanProposalApproval" SET "appliedAt"=$3,"appliedPlan"=$4 WHERE "userId"=$1 AND "proposalId"=$2',
          [...key, appliedAt, JSON.stringify(plan)],
        );
        await writeProposalAudit(client, key, "APPLY", null, appliedAt);
        return { data: { appliedAt: appliedAt.toISOString(), plan } };
      },
    );
  }
}
