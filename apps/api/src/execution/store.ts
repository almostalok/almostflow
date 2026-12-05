import { createHash } from "node:crypto";
import { HttpException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import type {
  ExecutionPage,
  ProjectCreate,
  ProjectRecord,
  ProjectUpdate,
  TaskCreate,
  TaskRecord,
  TaskUpdate,
} from "@almostflow/contracts/execution";
import { authError } from "../auth/policy.js";
import { transaction } from "../database.js";
import { calendarDayWindows } from "./calendar-recurrence.js";

type Resource = "Project" | "Task";
type Output = { Project: ProjectRecord; Task: TaskRecord };
type DateFields =
  "createdAt" | "updatedAt" | "targetAt" | "dueAt" | "completedAt";
type Row<K extends Resource> = {
  [Field in keyof Output[K]]: Field extends DateFields
    ? null extends Output[K][Field]
      ? Date | null
      : Date
    : Output[K][Field];
};
type CreationRow<K extends Resource> = Row<K> & {
  creationFingerprint: string;
  deletedAt: Date | null;
};

export interface PageOptions {
  limit: number;
  cursor?: { createdAt: string; id: string };
  planned?: string;
}

const metadata =
  '"id", "title", "description", "createdAt", "updatedAt", "version"';
const columns = {
  Project: metadata + ', "targetAt"',
  Task:
    metadata +
    ', "projectId", "dueAt", "priority", "status", "completedAt", to_char("plannedDay", \'YYYY-MM-DD\') AS "plannedDay", "estimatedMinutes"',
};
const relations = {
  Project: ["title", "description", "targetAt"],
  Task: [
    "title",
    "description",
    "projectId",
    "dueAt",
    "priority",
    "plannedDay",
    "estimatedMinutes",
  ],
} as const;

function serialize<K extends Resource>(row: Row<K>): Output[K] {
  return Object.fromEntries(
    Object.entries(row)
      .filter(
        ([field]) => field !== "creationFingerprint" && field !== "deletedAt",
      )
      .map(([field, value]) => [
        field,
        value instanceof Date ? value.toISOString() : value,
      ]),
  ) as Output[K];
}

function mustExist<T>(record: T | undefined): T {
  if (!record) throw authError(404, "NOT_FOUND", "Record not found.");
  return record;
}

function requireVersion(current: string, expected: string) {
  if (current !== expected) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "Record was updated.",
        details: { currentVersion: current },
      },
      409,
    );
  }
}

function projectUnavailable() {
  return authError(404, "NOT_FOUND", "Project not found.");
}

const TODAY_TASK_LIMIT = 50;

export async function readDueTasks(
  client: PoolClient,
  owner: string,
  day: string,
  timezone: string,
) {
  const windows = calendarDayWindows(day, timezone);
  if (windows.length === 0) return { dueTasks: [], hasMoreDueTasks: false };
  const result = await client.query<Row<"Task">>(
    `SELECT ${columns.Task} FROM "Task"
     JOIN unnest($2::timestamptz[], $3::timestamptz[]) AS bounds(from_at, to_at)
       ON "dueAt" >= bounds.from_at AND "dueAt" < bounds.to_at
     WHERE "userId" = $1 AND "deletedAt" IS NULL
     ORDER BY "dueAt", "id" LIMIT $4`,
    [
      owner,
      windows.map(({ fromAt }) => fromAt),
      windows.map(({ toAt }) => toAt),
      TODAY_TASK_LIMIT + 1,
    ],
  );
  return {
    dueTasks: result.rows.slice(0, TODAY_TASK_LIMIT).map(serialize<"Task">),
    hasMoreDueTasks: result.rows.length > TODAY_TASK_LIMIT,
  };
}

export class ExecutionStore {
  constructor(private readonly pool: Pool) {}

  async list<K extends Resource>(
    resource: K,
    userId: string,
    options: PageOptions,
  ): Promise<ExecutionPage<Output[K]>> {
    const filters = options.planned === undefined ? [] : [options.planned];
    const plannedFilter =
      options.planned === "inbox"
        ? "AND $5::text = 'inbox' AND \"plannedDay\" IS NULL AND \"status\" = 'OPEN'"
        : options.planned
          ? 'AND "plannedDay" = $5::date'
          : "";
    const result = await this.pool.query<Row<K>>(
      `SELECT ${columns[resource]} FROM "${resource}"
       WHERE "userId" = $1 AND "deletedAt" IS NULL
       AND ($2::timestamptz IS NULL OR ("createdAt", "id") > ($2::timestamptz, $3::uuid))
       ${plannedFilter}
       ORDER BY "createdAt", "id" LIMIT $4`,
      [
        userId,
        options.cursor?.createdAt ?? null,
        options.cursor?.id ?? null,
        options.limit + 1,
        ...filters,
      ],
    );
    const items = result.rows.slice(0, options.limit).map(serialize<K>);
    const last = items.at(-1);
    const nextCursor =
      result.rows.length > options.limit && last
        ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
            "base64url",
          )
        : null;
    return { items, nextCursor };
  }

  async get<K extends Resource>(
    resource: K,
    userId: string,
    id: string,
  ): Promise<Output[K]> {
    const result = await this.pool.query<Row<K>>(
      `SELECT ${columns[resource]} FROM "${resource}" WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL`,
      [userId, id],
    );
    return serialize(mustExist(result.rows[0]));
  }

  createProject(userId: string, input: ProjectCreate) {
    return this.create("Project", userId, input.id, [
      input.title,
      input.description ?? null,
      input.targetAt ?? null,
    ]);
  }

  createTask(userId: string, input: TaskCreate) {
    return this.create(
      "Task",
      userId,
      input.id,
      [
        input.title,
        input.description ?? null,
        input.projectId ?? null,
        input.dueAt ?? null,
        input.priority,
        input.plannedDay ?? null,
        input.estimatedMinutes ?? null,
      ],
      input.projectId,
    );
  }

  private async create<K extends Resource>(
    resource: K,
    userId: string,
    id: string,
    values: (string | number | null)[],
    projectId?: string | null,
  ): Promise<{ record: Output[K]; created: boolean }> {
    // Keep queued creates from older clients identical after the schema upgrade.
    const original =
      resource === "Task" && values.slice(5).every((value) => value === null)
        ? values.slice(0, 5)
        : values;
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(original))
      .digest("hex");
    return transaction(this.pool, async (client) => {
      const existing = await this.findCreation(client, resource, userId, id);
      if (existing) return this.replay(existing, fingerprint);
      if (projectId) await this.requireProject(client, userId, projectId);

      const fields = relations[resource].map((name) => `"${name}"`).join(", ");
      const placeholders = values.map((_, index) => `$${index + 4}`).join(", ");
      const result = await client.query<Row<K>>(
        `INSERT INTO "${resource}" ("userId", "id", "creationFingerprint", ${fields})
         VALUES ($1, $2, $3, ${placeholders})
         ON CONFLICT ("userId", "id") DO NOTHING RETURNING ${columns[resource]}`,
        [userId, id, fingerprint, ...values],
      );
      if (result.rows[0])
        return { record: serialize(result.rows[0]), created: true };
      const winningRow = await this.findCreation(client, resource, userId, id);
      return this.replay(mustExist(winningRow), fingerprint);
    });
  }

  private async findCreation<K extends Resource>(
    client: PoolClient,
    resource: K,
    userId: string,
    id: string,
  ) {
    const result = await client.query<CreationRow<K>>(
      `SELECT ${columns[resource]}, "creationFingerprint", "deletedAt" FROM "${resource}" WHERE "userId" = $1 AND "id" = $2`,
      [userId, id],
    );
    return result.rows[0];
  }

  private replay<K extends Resource>(
    row: CreationRow<K>,
    fingerprint: string,
  ): { record: Output[K]; created: false } {
    const { creationFingerprint, deletedAt } = row;
    if (deletedAt) throw authError(404, "NOT_FOUND", "Record not found.");
    if (creationFingerprint !== fingerprint) {
      throw authError(
        409,
        "CREATION_CONFLICT",
        "Record ID was already used for another create request.",
      );
    }
    return { record: serialize<K>(row), created: false };
  }

  private async requireProject(
    client: PoolClient,
    userId: string,
    projectId: string,
  ) {
    const result = await client.query(
      'SELECT "id" FROM "Project" WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL FOR SHARE',
      [userId, projectId],
    );
    if (!result.rowCount) throw projectUnavailable();
  }

  updateProject(
    userId: string,
    id: string,
    version: string,
    input: ProjectUpdate,
  ) {
    return this.update("Project", userId, id, version, input);
  }

  updateTask(userId: string, id: string, version: string, input: TaskUpdate) {
    return this.update("Task", userId, id, version, input, input.projectId);
  }

  private async update<K extends Resource>(
    resource: K,
    userId: string,
    id: string,
    version: string,
    changes: ProjectUpdate | TaskUpdate,
    projectId?: string | null,
  ): Promise<Output[K]> {
    return transaction(this.pool, async (client) => {
      const current = await this.lock(client, resource, userId, id);
      requireVersion(current.version, version);
      if (projectId) await this.requireProject(client, userId, projectId);

      const updates: string[] = [];
      const values: (string | number | null)[] = [userId, id];
      const allowed: Record<string, string | number | null | undefined> =
        changes;
      for (const field of relations[resource]) {
        const value = allowed[field];
        if (value === undefined) continue;
        values.push(value);
        updates.push(`"${field}" = $${values.length}`);
      }
      const result = await client.query<Row<K>>(
        `UPDATE "${resource}" SET ${updates.join(", ")},
         "updatedAt" = clock_timestamp(), "version" = "version" + 1
         WHERE "userId" = $1 AND "id" = $2 RETURNING ${columns[resource]}`,
        values,
      );
      return serialize(mustExist(result.rows[0]));
    });
  }

  async delete(
    resource: Resource,
    userId: string,
    id: string,
    version: string,
  ): Promise<void> {
    await transaction(this.pool, async (client) => {
      const row = await this.lock(client, resource, userId, id);
      requireVersion(row.version, version);
      if (resource === "Project") {
        const assignments = await client.query(
          'SELECT 1 FROM "Task" WHERE "userId" = $1 AND "projectId" = $2 AND "deletedAt" IS NULL LIMIT 1',
          [userId, id],
        );
        if (assignments.rowCount) {
          throw authError(
            409,
            "PROJECT_HAS_TASKS",
            "Project still has assigned tasks.",
          );
        }
      }
      await client.query(
        `UPDATE "${resource}" SET "deletedAt" = clock_timestamp(),
         "updatedAt" = clock_timestamp(), "version" = "version" + 1
         WHERE "userId" = $1 AND "id" = $2`,
        [userId, id],
      );
    });
  }

  async complete(userId: string, id: string): Promise<TaskRecord> {
    return transaction(this.pool, async (client) => {
      const current = await this.lock(client, "Task", userId, id);
      if (current.status === "COMPLETED") return serialize(current);
      const result = await client.query<Row<"Task">>(
        `UPDATE "Task" SET "status" = 'COMPLETED', "completedAt" = statement_timestamp(),
         "updatedAt" = statement_timestamp(), "version" = "version" + 1
         WHERE "userId" = $1 AND "id" = $2 RETURNING ${columns.Task}`,
        [userId, id],
      );
      return serialize(mustExist(result.rows[0]));
    });
  }

  private async lock<K extends Resource>(
    client: PoolClient,
    resource: K,
    userId: string,
    id: string,
  ): Promise<Row<K>> {
    const result = await client.query<Row<K>>(
      `SELECT ${columns[resource]} FROM "${resource}" WHERE "userId" = $1 AND "id" = $2 AND "deletedAt" IS NULL FOR UPDATE`,
      [userId, id],
    );
    return mustExist(result.rows[0]);
  }
}

export async function readPlannedTasks(
  client: PoolClient,
  owner: string,
  day: string,
) {
  const { rows } = await client.query<Row<"Task">>(
    `SELECT ${columns.Task} FROM "Task" WHERE "userId" = $1 AND "plannedDay" = $2::date
      AND "deletedAt" IS NULL ORDER BY "createdAt", "id" LIMIT $3`,
    [owner, day, TODAY_TASK_LIMIT],
  );
  return rows.map(serialize<"Task">);
}
