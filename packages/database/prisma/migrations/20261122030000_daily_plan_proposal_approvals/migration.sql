CREATE TABLE "DailyPlanProposalApproval" (
    "userId" UUID NOT NULL,
    "proposalId" UUID NOT NULL,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL,
    "appliedAt" TIMESTAMPTZ(3),
    "appliedPlan" JSONB,
    CONSTRAINT "DailyPlanProposalApproval_pkey" PRIMARY KEY ("userId", "proposalId"),
    CONSTRAINT "DailyPlanProposalApproval_userId_proposalId_fkey" FOREIGN KEY ("userId", "proposalId")
        REFERENCES "DailyPlanProposal"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyPlanProposalApproval_receipt_check" CHECK (
        ("appliedAt" IS NULL AND "appliedPlan" IS NULL)
        OR ("appliedAt" >= "approvedAt" AND jsonb_typeof("appliedPlan") = 'object'
            AND "appliedAt" IS NOT NULL AND "appliedPlan" IS NOT NULL)
    )
);
