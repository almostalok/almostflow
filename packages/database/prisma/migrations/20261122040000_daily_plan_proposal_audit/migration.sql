CREATE TABLE "DailyPlanProposalAudit" (
    "userId" UUID NOT NULL,
    "proposalId" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "DailyPlanProposalAudit_pkey" PRIMARY KEY ("userId", "proposalId", "id"),
    CONSTRAINT "DailyPlanProposalAudit_userId_proposalId_fkey" FOREIGN KEY ("userId", "proposalId")
        REFERENCES "DailyPlanProposal"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyPlanProposalAudit_action_check" CHECK ("action" IN ('APPROVE', 'APPLY')),
    CONSTRAINT "DailyPlanProposalAudit_outcome_check" CHECK (
        ("outcome" = 'SUCCEEDED' AND "reason" IS NULL)
        OR ("outcome" = 'REJECTED' AND "reason" IS NOT NULL AND "reason" IN (
            'PROPOSAL_APPROVAL_REQUIRED', 'PROPOSAL_EXPIRED', 'PROPOSAL_EMPTY',
            'PROPOSAL_PLAN_STALE', 'PROPOSAL_TASKS_STALE', 'PROPOSAL_OPERATION_FAILED'
        ))
    ),
    CONSTRAINT "DailyPlanProposalAudit_userId_proposalId_action_reason_key"
        UNIQUE NULLS NOT DISTINCT ("userId", "proposalId", "action", "reason")
);

CREATE INDEX "DailyPlanProposalAudit_userId_proposalId_createdAt_id_idx"
    ON "DailyPlanProposalAudit"("userId", "proposalId", "createdAt", "id");

INSERT INTO "DailyPlanProposalAudit" ("userId", "proposalId", "action", "outcome", "createdAt")
SELECT "userId", "proposalId", 'APPROVE', 'SUCCEEDED', "approvedAt"
FROM "DailyPlanProposalApproval"
UNION ALL
SELECT "userId", "proposalId", 'APPLY', 'SUCCEEDED', "appliedAt"
FROM "DailyPlanProposalApproval"
WHERE "appliedAt" IS NOT NULL
ON CONFLICT DO NOTHING;
