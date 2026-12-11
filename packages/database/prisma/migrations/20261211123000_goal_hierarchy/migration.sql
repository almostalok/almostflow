ALTER TABLE "Goal"
  ADD COLUMN "parentGoalId" UUID,
  ADD CONSTRAINT "Goal_userId_parentGoalId_fkey" FOREIGN KEY ("userId", "parentGoalId")
    REFERENCES "Goal" ("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
CREATE INDEX "Goal_userId_parentGoalId_idx" ON "Goal" ("userId", "parentGoalId");
