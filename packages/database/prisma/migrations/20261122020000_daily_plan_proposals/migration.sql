CREATE TABLE "DailyPlanProposal" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "timezone" TEXT NOT NULL,
    "budgetMinutes" INTEGER NOT NULL,
    "basePlanVersion" INTEGER NOT NULL,
    "basePlanApprovedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours'),
    CONSTRAINT "DailyPlanProposal_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "DailyPlanProposal_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyPlanProposal_budgetMinutes_check" CHECK ("budgetMinutes" BETWEEN 15 AND 720),
    CONSTRAINT "DailyPlanProposal_basePlanVersion_check" CHECK ("basePlanVersion" >= 0),
    CONSTRAINT "DailyPlanProposal_expiry_check" CHECK ("expiresAt" > "createdAt")
);

CREATE TABLE "DailyPlanProposalItem" (
    "userId" UUID NOT NULL,
    "proposalId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "taskVersion" BIGINT NOT NULL,
    "plannedMinutes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    CONSTRAINT "DailyPlanProposalItem_pkey" PRIMARY KEY ("userId", "proposalId", "taskId"),
    CONSTRAINT "DailyPlanProposalItem_userId_proposalId_fkey" FOREIGN KEY ("userId", "proposalId")
        REFERENCES "DailyPlanProposal"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyPlanProposalItem_userId_taskId_fkey" FOREIGN KEY ("userId", "taskId")
        REFERENCES "Task"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT "DailyPlanProposalItem_plannedMinutes_check" CHECK ("plannedMinutes" BETWEEN 1 AND 30),
    CONSTRAINT "DailyPlanProposalItem_position_check" CHECK ("position" BETWEEN 1 AND 24),
    CONSTRAINT "DailyPlanProposalItem_taskVersion_check" CHECK ("taskVersion" > 0)
);

CREATE INDEX "DailyPlanProposal_userId_createdAt_id_idx" ON "DailyPlanProposal"("userId", "createdAt", "id");
CREATE UNIQUE INDEX "DailyPlanProposalItem_userId_proposalId_position_key" ON "DailyPlanProposalItem"("userId", "proposalId", "position");
CREATE INDEX "DailyPlanProposalItem_userId_taskId_idx" ON "DailyPlanProposalItem"("userId", "taskId");
