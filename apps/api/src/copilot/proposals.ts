import {
  Body,
  Controller,
  Get,
  Header,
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
  type DailyPlanProposalsPage,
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

type ProposalRow = Omit<
  DailyPlanProposal,
  "createdAt" | "expiresAt" | "basePlanApprovedAt" | "items"
> & {
  createdAt: Date;
  expiresAt: Date;
  basePlanApprovedAt: Date | null;
};
type ProposalReadRow = ProposalRow & { items: DailyPlanProposalItem[] };
type ProposalKey = [userId: string, proposalId: string];

const fields = `p."id", to_char(p."day", 'YYYY-MM-DD') AS "day", p."timezone", p."budgetMinutes",
  p."basePlanVersion", p."basePlanApprovedAt", p."createdAt", p."expiresAt"`;
const itemsField = `COALESCE((
  SELECT jsonb_agg(jsonb_build_object(
    'taskId', i."taskId", 'title', i."title", 'taskVersion', i."taskVersion"::text,
    'plannedMinutes', i."plannedMinutes"
  ) ORDER BY i."position")
  FROM "DailyPlanProposalItem" i WHERE i."userId"=p."userId" AND i."proposalId"=p."id"
), '[]'::jsonb) AS "items"`;

function record(row: ProposalReadRow): DailyPlanProposal {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    basePlanApprovedAt: row.basePlanApprovedAt?.toISOString() ?? null,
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
    `SELECT ${fields}, ${itemsField} FROM "DailyPlanProposal" p WHERE p."userId"=$1 AND p."id"=$2`,
    key,
  );
  if (!row) throw missing();
  return record(row);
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
      `SELECT ${fields}, ${itemsField} FROM "DailyPlanProposal" p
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
      return { data: record({ ...proposal, items }) };
    });
  }
}
