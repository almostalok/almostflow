import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { ExecutionPage } from "@almostflow/contracts/execution";
import type {
  GoalCreate,
  GoalRecord,
  GoalUpdate,
  MilestoneCreate,
  MilestoneRecord,
  MilestoneUpdate,
} from "@almostflow/contracts/goals";
import type { Pool, PoolClient } from "pg";
import { authError, invalidRequest } from "../auth/policy.js";
import { DATABASE_POOL, transaction } from "../database.js";
import type { PageOptions } from "../execution/store.js";

type Records = { Goal: GoalRecord; GoalMilestone: MilestoneRecord };
type Updates = { Goal: GoalUpdate; GoalMilestone: MilestoneUpdate };
type Keys = {
  Goal: [owner: string, id: string];
  GoalMilestone: [owner: string, goal: string, id: string];
};
export type GoalKey = Keys["Goal"];
export type MilestoneKey = Keys["GoalMilestone"];
export type MilestonePage = { limit: number; cursor?: number };

type Resource = keyof Records;
type RecordRow<K extends Resource> = Omit<Records[K], "completedAt"> & {
  completedAt: Date | null;
};
type RowState = {
  version: string;
  completedFromVersion: string | null;
  deletedAt: Date | null;
  creationFingerprint: string;
};

const common = `r."id", r."title", to_char(r."targetDate", 'YYYY-MM-DD') AS "targetDate",
  CASE WHEN r."completedAt" IS NULL THEN 'OPEN' ELSE 'COMPLETED' END AS "status",
  r."completedAt", r."version"`;
const counts = `CROSS JOIN LATERAL (
  SELECT count(*)::int AS "milestoneCount",
         count(*) FILTER (WHERE m."completedAt" IS NOT NULL)::int AS "completedMilestoneCount"
  FROM "GoalMilestone" m
  WHERE m."userId" = r."userId" AND m."goalId" = r."id" AND m."deletedAt" IS NULL
) counts`;
const selectors = {
  Goal: `${common}, r."category", counts."milestoneCount", counts."completedMilestoneCount"`,
  GoalMilestone: `${common}, r."goalId", r."position"`,
};
const scopes = {
  Goal: 'r."userId" = $1 AND r."id" = $2',
  GoalMilestone: 'r."userId" = $1 AND r."goalId" = $2 AND r."id" = $3',
};
const editable = {
  Goal: ["title", "category", "targetDate"],
  GoalMilestone: ["title", "targetDate"],
} as const;

function serialize<K extends Resource>(row: RecordRow<K>): Records[K] {
  return {
    ...row,
    completedAt: row.completedAt?.toISOString() ?? null,
  } as Records[K];
}

function missing() {
  return authError(404, "NOT_FOUND", "Goal or milestone not found.");
}

function changed() {
  return authError(409, "VERSION_CONFLICT", "Goal or milestone was updated.");
}

function creationConflict() {
  return authError(
    409,
    "CREATION_CONFLICT",
    "Record ID was already used for a different creation.",
  );
}

function fingerprint(values: (string | null)[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export async function requireParent(
  client: PoolClient,
  key: GoalKey,
  lock: "SHARE" | "UPDATE",
) {
  const result = await client.query(
    `SELECT 1 FROM "Goal" WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL FOR ${lock}`,
    key,
  );
  if (!result.rowCount) throw missing();
}

async function lockedState<K extends Resource>(
  client: PoolClient,
  resource: K,
  key: Keys[K],
): Promise<RowState | undefined> {
  const result = await client.query<RowState>(
    `SELECT r."version", r."completedFromVersion", r."deletedAt", r."creationFingerprint"
     FROM "${resource}" r WHERE ${scopes[resource]} FOR UPDATE`,
    key,
  );
  return result.rows[0];
}

async function record<K extends Resource>(
  db: Pool | PoolClient,
  resource: K,
  key: Keys[K],
): Promise<Records[K]> {
  const result = await db.query<RecordRow<K>>(
    `SELECT ${selectors[resource]} FROM "${resource}" r
     ${resource === "Goal" ? counts : ""}
     WHERE ${scopes[resource]} AND r."deletedAt" IS NULL`,
    key,
  );
  if (!result.rows[0]) throw missing();
  return serialize<K>(result.rows[0]);
}

@Injectable()
export class GoalStore {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async listGoals(
    owner: string,
    options: PageOptions,
  ): Promise<ExecutionPage<GoalRecord>> {
    const result = await this.pool.query<
      RecordRow<"Goal"> & { createdAt: Date }
    >(
      `SELECT ${selectors.Goal}, r."createdAt" FROM "Goal" r ${counts}
       WHERE r."userId" = $1 AND r."deletedAt" IS NULL
       AND ($2::timestamptz IS NULL OR (r."createdAt", r."id") > ($2::timestamptz, $3::uuid))
       ORDER BY r."createdAt", r."id" LIMIT $4`,
      [
        owner,
        options.cursor?.createdAt ?? null,
        options.cursor?.id ?? null,
        options.limit + 1,
      ],
    );
    const rows = result.rows.slice(0, options.limit);
    let nextCursor: string | null = null;
    const items = rows.map(({ createdAt, ...row }, index) => {
      if (index === options.limit - 1 && result.rows.length > options.limit)
        nextCursor = Buffer.from(
          JSON.stringify([createdAt.toISOString(), row.id]),
        ).toString("base64url");
      return serialize<"Goal">(row);
    });
    return { items, nextCursor };
  }

  async listMilestones(
    key: GoalKey,
    { limit, cursor }: MilestonePage,
  ): Promise<ExecutionPage<MilestoneRecord>> {
    return transaction(this.pool, async (client) => {
      await requireParent(client, key, "SHARE");
      const result = await client.query<RecordRow<"GoalMilestone">>(
        `SELECT ${selectors.GoalMilestone} FROM "GoalMilestone" r
         WHERE r."userId" = $1 AND r."goalId" = $2
           AND r."deletedAt" IS NULL AND r."position" > $3
         ORDER BY r."position" LIMIT $4`,
        [...key, cursor ?? 0, limit + 1],
      );
      const items = result.rows.slice(0, limit).map(serialize<"GoalMilestone">);
      return {
        items,
        nextCursor:
          result.rows.length > limit ? String(items.at(-1)!.position) : null,
      };
    });
  }

  getGoal(key: GoalKey) {
    return record(this.pool, "Goal", key);
  }

  getMilestone(key: MilestoneKey) {
    return transaction(this.pool, async (client) => {
      await requireParent(client, [key[0], key[1]], "SHARE");
      return record(client, "GoalMilestone", key);
    });
  }

  createGoal(
    owner: string,
    { id, title, category = null, targetDate = null }: GoalCreate,
  ) {
    const key: GoalKey = [owner, id];
    const digest = fingerprint([title, category, targetDate]);
    return transaction(this.pool, async (client) => {
      const result = await client.query(
        `INSERT INTO "Goal" ("userId", "id", "title", "category", "targetDate", "creationFingerprint")
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ("userId", "id") DO NOTHING`,
        [...key, title, category, targetDate, digest],
      );
      return this.creationResult(
        client,
        "Goal",
        key,
        digest,
        result.rowCount === 1,
      );
    });
  }

  createMilestone(
    parent: GoalKey,
    { id, title, targetDate = null }: MilestoneCreate,
  ) {
    const key: MilestoneKey = [...parent, id];
    const digest = fingerprint([title, targetDate]);
    return transaction(this.pool, async (client) => {
      await requireParent(client, parent, "UPDATE");
      const result = await client.query(
        `INSERT INTO "GoalMilestone" ("userId", "goalId", "id", "title", "targetDate",
          "creationFingerprint", "position")
         SELECT $1, $2, $3, $4, $5, $6, coalesce(max("position"), 0) + 1
         FROM "GoalMilestone" WHERE "userId" = $1 AND "goalId" = $2
         ON CONFLICT ("userId", "id") DO NOTHING`,
        [...key, title, targetDate, digest],
      );
      return this.creationResult(
        client,
        "GoalMilestone",
        key,
        digest,
        result.rowCount === 1,
      );
    });
  }

  private async creationResult<K extends Resource>(
    client: PoolClient,
    resource: K,
    key: Keys[K],
    digest: string,
    created: boolean,
  ) {
    if (!created) {
      const state = await lockedState(client, resource, key);
      if (state?.deletedAt) throw missing();
      if (!state || state.creationFingerprint !== digest)
        throw creationConflict();
    }
    return { record: await record(client, resource, key), created };
  }

  update<K extends Resource>(
    resource: K,
    key: Keys[K],
    version: string,
    input: Updates[K],
  ) {
    return this.mutate(resource, key, async (client, state) => {
      if (state.deletedAt) throw missing();
      if (state.version !== version) throw changed();
      const fields = input as GoalUpdate;
      const values: (string | null)[] = [...key];
      const assignments: string[] = [];
      for (const field of editable[resource]) {
        const value = fields[field];
        if (value !== undefined) {
          values.push(value);
          assignments.push(`"${field}" = $${values.length}`);
        }
      }
      if (!assignments.length) throw invalidRequest();
      await client.query(
        `UPDATE "${resource}" r SET ${assignments.join(", ")},
         "updatedAt" = clock_timestamp(), "version" = "version" + 1
         WHERE ${scopes[resource]}`,
        values,
      );
      return record(client, resource, key);
    });
  }

  complete<K extends Resource>(resource: K, key: Keys[K], version?: string) {
    return this.mutate(resource, key, async (client, state) => {
      if (state.deletedAt) throw missing();
      if (
        version !== undefined &&
        version !== state.version &&
        version !== state.completedFromVersion
      )
        throw changed();
      if (!state.completedFromVersion) {
        await client.query(
          `UPDATE "${resource}" r SET "completedAt" = statement_timestamp(),
           "completedFromVersion" = "version", "updatedAt" = statement_timestamp(),
           "version" = "version" + 1 WHERE ${scopes[resource]}`,
          [...key],
        );
      }
      return record(client, resource, key);
    });
  }

  remove<K extends Resource>(resource: K, key: Keys[K], version: string) {
    return this.mutate(resource, key, async (client, state) => {
      if (state.deletedAt) {
        if (BigInt(state.version) === BigInt(version) + 1n) return;
        throw missing();
      }
      if (state.version !== version) throw changed();
      await client.query(
        `UPDATE "${resource}" r SET "deletedAt" = statement_timestamp(),
         "updatedAt" = statement_timestamp(), "version" = "version" + 1 WHERE ${scopes[resource]}`,
        [...key],
      );
    });
  }

  private async mutate<K extends Resource, T>(
    resource: K,
    key: Keys[K],
    apply: (client: PoolClient, state: RowState) => Promise<T>,
  ): Promise<T> {
    return transaction(this.pool, async (client) => {
      if (resource === "GoalMilestone")
        await requireParent(client, [key[0], key[1]], "UPDATE");
      const state = await lockedState(client, resource, key);
      if (!state) throw missing();
      return apply(client, state);
    });
  }
}
