import { HttpException } from "@nestjs/common";
import {
  dailyPlanProposalAuditEventSchema,
  dailyPlanProposalAuditReasons,
  type DailyPlanProposalAuditEvent,
  type DailyPlanProposalAuditPage,
} from "@almostflow/contracts/copilot";
import type { PoolClient } from "pg";

export type ProposalKey = [userId: string, proposalId: string];
export type AuditAction = DailyPlanProposalAuditEvent["action"];
type AuditReason = NonNullable<DailyPlanProposalAuditEvent["reason"]>;
const rejectionReasons: ReadonlySet<unknown> = new Set(
  dailyPlanProposalAuditReasons,
);

export function auditReason(error: unknown): AuditReason | undefined {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (
      typeof body === "object" &&
      "code" in body &&
      rejectionReasons.has(body.code)
    ) {
      return body.code as AuditReason;
    }
  }
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    /^\d{2}[A-Z0-9]{3}$/.test(error.code)
  ) {
    return "PROPOSAL_OPERATION_FAILED";
  }
}

export async function writeProposalAudit(
  client: PoolClient,
  key: ProposalKey,
  action: AuditAction,
  reason: AuditReason | null,
  at: Date | null = null,
) {
  await client.query(
    `INSERT INTO "DailyPlanProposalAudit" ("userId","proposalId","action","outcome","reason","createdAt")
     VALUES ($1,$2,$3,$4,$5,COALESCE($6::timestamptz,clock_timestamp())) ON CONFLICT DO NOTHING`,
    [...key, action, reason === null ? "SUCCEEDED" : "REJECTED", reason, at],
  );
}

export async function readProposalAudit(
  client: PoolClient,
  key: ProposalKey,
  [createdAt, id]: [string | null, string | null],
  limit: number,
): Promise<DailyPlanProposalAuditPage> {
  const { rows } = await client.query<
    Omit<DailyPlanProposalAuditEvent, "createdAt"> & { createdAt: Date }
  >(
    `SELECT "id","action","outcome","reason","createdAt" FROM "DailyPlanProposalAudit"
     WHERE "userId"=$1 AND "proposalId"=$2
       AND ($3::timestamptz IS NULL OR ("createdAt","id") < ($3::timestamptz,$4::uuid))
     ORDER BY "createdAt" DESC,"id" DESC LIMIT $5`,
    [...key, createdAt, id, limit + 1],
  );
  const items = rows.slice(0, limit).map((row) =>
    dailyPlanProposalAuditEventSchema.parse({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }),
  );
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
            "base64url",
          )
        : null,
  };
}
