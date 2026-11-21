import { Inject, Injectable } from "@nestjs/common";
import type {
  GoalLinkCreate,
  GoalLinkProgressRecord,
  GoalLinkRecord,
} from "@almostflow/contracts/goals";
import type { Pool, PoolClient } from "pg";
import { authError } from "../auth/policy.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { requireParent, type GoalKey } from "./store.js";

type LinkKey = [...GoalKey, linkId: string];
type LinkState = {
  taskId: string | null;
  projectId: string | null;
  deletedAt: Date | null;
  version: string;
};

const visibleFields = `l."id", CASE WHEN l."taskId" IS NOT NULL THEN 'TASK' ELSE 'PROJECT' END AS "kind",
  coalesce(l."taskId", l."projectId") AS "recordId", coalesce(t."title", p."title") AS "title",
  l."version"::text AS "version"`;
const visibleJoins = `
  LEFT JOIN "Task" t ON t."userId" = l."userId" AND t."id" = l."taskId" AND t."deletedAt" IS NULL
  LEFT JOIN "Project" p ON p."userId" = l."userId" AND p."id" = l."projectId" AND p."deletedAt" IS NULL`;
const targets = {
  TASK: { table: "Task", field: "taskId" },
  PROJECT: { table: "Project", field: "projectId" },
} as const;

function missing() {
  return authError(404, "NOT_FOUND", "Goal link or linked record not found.");
}

async function lockedLink(client: PoolClient, key: LinkKey) {
  const result = await client.query<LinkState>(
    `SELECT "taskId", "projectId", "deletedAt", "version" FROM "GoalLink"
     WHERE "userId" = $1 AND "goalId" = $2 AND "id" = $3 FOR UPDATE`,
    key,
  );
  return result.rows[0];
}

async function record(client: PoolClient, key: LinkKey) {
  const result = await client.query<GoalLinkRecord>(
    `SELECT ${visibleFields} FROM "GoalLink" l ${visibleJoins}
     WHERE l."userId" = $1 AND l."goalId" = $2 AND l."id" = $3 AND l."deletedAt" IS NULL`,
    key,
  );
  const row = result.rows[0];
  if (!row) throw missing();
  return row;
}

@Injectable()
export class GoalLinkStore {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  progress(key: GoalKey): Promise<GoalLinkProgressRecord> {
    return transaction(this.pool, async (client) => {
      await requireParent(client, key, "SHARE");
      const result = await client.query<GoalLinkProgressRecord>(
        `WITH links AS (
           SELECT * FROM "GoalLink" WHERE "userId" = $1 AND "goalId" = $2 AND "deletedAt" IS NULL
         ), items AS (
           SELECT ${visibleFields}, l."createdAt" FROM links l ${visibleJoins}
         ), contributions AS (
           SELECT t."id", t."status" FROM links l
           JOIN "Task" t ON t."userId" = l."userId" AND t."id" = l."taskId" AND t."deletedAt" IS NULL
           UNION
           SELECT t."id", t."status" FROM links l
           JOIN "Project" p ON p."userId" = l."userId" AND p."id" = l."projectId" AND p."deletedAt" IS NULL
           JOIN "Task" t ON t."userId" = p."userId" AND t."projectId" = p."id" AND t."deletedAt" IS NULL
         )
         SELECT (
           SELECT coalesce(jsonb_agg(to_jsonb(i) - 'createdAt' ORDER BY i."createdAt", i."id"), '[]'::jsonb)
           FROM items i
         ) AS items,
         count(*)::int AS "taskCount",
         count(*) FILTER (WHERE "status" = 'COMPLETED')::int AS "completedTaskCount"
         FROM contributions`,
        key,
      );
      return result.rows[0];
    });
  }

  create(parent: GoalKey, input: GoalLinkCreate) {
    const key: LinkKey = [...parent, input.id];
    const target = targets[input.kind];
    return transaction(this.pool, async (client) => {
      await requireParent(client, parent, "UPDATE");
      const existing = await lockedLink(client, key);
      if (existing) {
        if (existing.deletedAt) throw missing();
        if (existing[target.field] !== input.recordId)
          throw authError(
            409,
            "CREATION_CONFLICT",
            "Link ID was already used for a different creation.",
          );
        return { record: await record(client, key), created: false };
      }

      const owned = await client.query(
        `SELECT 1 FROM "${target.table}" WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL FOR SHARE`,
        [parent[0], input.recordId],
      );
      if (!owned.rowCount) throw missing();

      const created = await client.query(
        `INSERT INTO "GoalLink" ("userId", "goalId", "id", "${target.field}")
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [...key, input.recordId],
      );
      if (!created.rowCount) {
        const duplicate = await client.query(
          `SELECT 1 FROM "GoalLink" WHERE "userId" = $1 AND "goalId" = $2 AND "${target.field}" = $3 AND "deletedAt" IS NULL`,
          [...parent, input.recordId],
        );
        if (duplicate.rowCount)
          throw authError(
            409,
            "LINK_EXISTS",
            "This record is already linked to the goal.",
          );
        throw authError(
          409,
          "CREATION_CONFLICT",
          "Link ID was already used for a different creation.",
        );
      }
      return { record: await record(client, key), created: true };
    });
  }

  remove(key: LinkKey, version: string) {
    return transaction(this.pool, async (client) => {
      await requireParent(client, [key[0], key[1]], "UPDATE");
      const existing = await lockedLink(client, key);
      if (!existing) throw missing();
      if (existing.deletedAt) {
        if (BigInt(existing.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      if (existing.version !== version)
        throw authError(409, "VERSION_CONFLICT", "Goal link was updated.");
      await client.query(
        `UPDATE "GoalLink" SET "deletedAt" = statement_timestamp(), "version" = "version" + 1
         WHERE "userId" = $1 AND "goalId" = $2 AND "id" = $3`,
        key,
      );
    });
  }
}
