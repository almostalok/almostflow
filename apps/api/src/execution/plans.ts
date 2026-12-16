import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  planDateSchema,
  planDraftSchema,
  planApprovalSchema,
  type DailyPlanRecord,
} from "@almostflow/contracts/execution";
import type { IncomingMessage } from "node:http";
import type { Pool, PoolClient } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import { authError, invalidRequest, type AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { requireExpectedOwner } from "./controller.js";

type PlanRow = {
  day: string;
  timezone: string;
  version: number;
  approvedAt: Date | null;
};
const fields =
  'to_char("day", \'YYYY-MM-DD\') AS "day", "timezone", "version", "approvedAt"';
const conflict = () =>
  authError(409, "PLAN_CONFLICT", "Refresh the plan before trying again.");

function planDate(value: string) {
  const result = planDateSchema.safeParse(value);
  if (!result.success) throw invalidRequest();
  return result.data;
}

async function items(
  db: Pool | PoolClient,
  key: [string, string],
  activeOnly = false,
) {
  const result = await db.query<DailyPlanRecord["items"][number]>(
    `SELECT i."taskId", i."plannedMinutes", t."title"
     FROM "DailyPlanItem" i JOIN "Task" t ON t."userId" = i."userId" AND t."id" = i."taskId"
     WHERE i."userId" = $1 AND i."day" = $2
       AND (NOT $3::boolean OR t."deletedAt" IS NULL) ORDER BY i."position"`,
    [...key, activeOnly],
  );
  return result.rows;
}

export async function readDailyPlan(
  client: PoolClient,
  key: [string, string],
  activeItemsOnly = false,
): Promise<DailyPlanRecord | null> {
  const result = await client.query<PlanRow>(
    `SELECT ${fields} FROM "DailyPlan" WHERE "userId" = $1 AND "day" = $2 FOR SHARE`,
    key,
  );
  const plan = result.rows[0];
  if (!plan) return null;
  return {
    ...plan,
    approvedAt: plan.approvedAt?.toISOString() ?? null,
    items: await items(client, key, activeItemsOnly),
  };
}

export async function claimDailyPlanDraft(
  client: PoolClient,
  key: [string, string],
  timezone: string,
  version: number,
): Promise<PlanRow | undefined> {
  const result =
    version === 0
      ? await client.query<PlanRow>(
          `INSERT INTO "DailyPlan" ("userId", "day", "timezone") VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING RETURNING ${fields}`,
          [...key, timezone],
        )
      : await client.query<PlanRow>(
          `UPDATE "DailyPlan" SET "version" = "version" + 1
         WHERE "userId" = $1 AND "day" = $2 AND "version" = $3 AND "approvedAt" IS NULL RETURNING ${fields}`,
          [...key, version],
        );
  return result.rows[0];
}

export async function replaceDailyPlanItems(
  client: PoolClient,
  key: [string, string],
  planned: Pick<
    DailyPlanRecord["items"][number],
    "taskId" | "plannedMinutes"
  >[],
) {
  await client.query(
    'DELETE FROM "DailyPlanItem" WHERE "userId" = $1 AND "day" = $2',
    key,
  );
  if (planned.length) {
    await client.query(
      `INSERT INTO "DailyPlanItem" ("userId", "day", "taskId", "plannedMinutes", "position")
       SELECT $1, $2, item."taskId", item.minutes, item.position
       FROM unnest($3::uuid[], $4::int[]) WITH ORDINALITY AS item("taskId", minutes, position)`,
      [
        ...key,
        planned.map(({ taskId }) => taskId),
        planned.map(({ plannedMinutes }) => plannedMinutes),
      ],
    );
  }
  return items(client, key);
}

@Controller("v1/daily-plans")
export class DailyPlanController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get(":day")
  @Header("Cache-Control", "no-store")
  async get(@Req() request: IncomingMessage, @Param("day") day: string) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const key: [string, string] = [user.id, planDate(day)];
    return transaction(this.pool, async (client) => {
      const plan = await readDailyPlan(client, key);
      return {
        data: plan ?? {
          day,
          version: 0,
          timezone: user.timezone ?? "UTC",
          approvedAt: null,
          items: [],
        },
      };
    });
  }

  @Put(":day")
  @Header("Cache-Control", "no-store")
  async save(
    @Req() request: IncomingMessage,
    @Param("day") day: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const input = planDraftSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const key: [string, string] = [user.id, planDate(day)];
    return transaction(this.pool, async (client) => {
      const { version, items: planned } = input.data;
      const plan = await claimDailyPlanDraft(
        client,
        key,
        user.timezone ?? "UTC",
        version,
      );
      if (!plan) throw conflict();
      const taskIds = planned.map(({ taskId }) => taskId);
      const owned = await client.query(
        'SELECT "id" FROM "Task" WHERE "userId" = $1 AND "id" = ANY($2::uuid[]) AND "deletedAt" IS NULL ORDER BY "id" FOR SHARE',
        [user.id, taskIds],
      );
      if (owned.rowCount !== taskIds.length) {
        throw authError(
          404,
          "NOT_FOUND",
          "A task in the plan could not be found.",
        );
      }
      return {
        data: {
          ...plan,
          items: await replaceDailyPlanItems(client, key, planned),
        },
      };
    });
  }

  @Post(":day/reopen")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async reopen(
    @Req() request: IncomingMessage,
    @Param("day") day: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const input = planApprovalSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const key: [string, string] = [user.id, planDate(day)];
    return transaction(this.pool, async (client) => {
      const result = await client.query<PlanRow>(
        `UPDATE "DailyPlan" SET "approvedAt"=NULL, "version"="version"+1
         WHERE "userId"=$1 AND "day"=$2 AND "version"=$3 AND "approvedAt" IS NOT NULL RETURNING ${fields}`,
        [...key, input.data.version],
      );
      if (!result.rowCount) throw conflict();
      // Keep the tasks in the inbox while the user rebuilds this plan.
      await client.query(
        `UPDATE "Task" t SET "plannedDay"=NULL,"version"=t."version"+1,"updatedAt"=CURRENT_TIMESTAMP
        FROM "DailyPlanItem" i WHERE i."userId"=$1 AND i."day"=$2 AND t."userId"=i."userId"
        AND t.id=i."taskId" AND t."plannedDay"=i."day" AND t.status='OPEN' AND t."deletedAt" IS NULL`,
        key,
      );
      return { data: { ...result.rows[0], items: await items(client, key) } };
    });
  }

  @Post(":day/approve")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async approve(
    @Req() request: IncomingMessage,
    @Param("day") day: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    const input = planApprovalSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const key: [string, string] = [user.id, planDate(day)];
    return transaction(this.pool, async (client) => {
      const result = await client.query<PlanRow>(
        `SELECT ${fields} FROM "DailyPlan" WHERE "userId" = $1 AND "day" = $2 FOR UPDATE`,
        key,
      );
      const plan = result.rows[0];
      if (!plan) throw authError(404, "NOT_FOUND", "Plan not found.");
      if (
        plan.approvedAt &&
        (input.data.version === plan.version ||
          input.data.version + 1 === plan.version)
      ) {
        return { data: { ...plan, items: await items(client, key) } };
      }
      if (plan.version !== input.data.version || plan.approvedAt)
        throw conflict();
      const savedItems = await items(client, key);
      if (!savedItems.length)
        throw authError(
          409,
          "PLAN_EMPTY",
          "Add at least one task before approving.",
        );
      const updated = await client.query<PlanRow>(
        `UPDATE "DailyPlan" SET "approvedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
         WHERE "userId" = $1 AND "day" = $2 RETURNING ${fields}`,
        key,
      );
      await client.query(
        `UPDATE "Task" task SET "plannedDay" = item."day",
           "estimatedMinutes" = item."plannedMinutes",
           "version" = task."version" + 1, "updatedAt" = CURRENT_TIMESTAMP
         FROM "DailyPlanItem" item
         WHERE item."userId" = $1 AND item."day" = $2
           AND task."userId" = item."userId" AND task."id" = item."taskId"
           AND task."status" = 'OPEN' AND task."deletedAt" IS NULL
           AND (task."plannedDay" IS DISTINCT FROM item."day"
             OR task."estimatedMinutes" IS DISTINCT FROM item."plannedMinutes")`,
        key,
      );
      return { data: { ...updated.rows[0], items: savedItems } };
    });
  }
}
