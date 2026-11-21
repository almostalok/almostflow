CREATE TABLE "ExecutionAnalyticsDay" (
    "userId" UUID NOT NULL,
    "timezone" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "tasksCompleted" INTEGER NOT NULL,
    "habitCheckIns" INTEGER NOT NULL,
    "focusSeconds" BIGINT NOT NULL,
    "approvedPlans" INTEGER NOT NULL,
    "goalsCompleted" INTEGER NOT NULL,
    "milestonesCompleted" INTEGER NOT NULL,
    "rebuiltAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExecutionAnalyticsDay_pkey" PRIMARY KEY ("userId", "timezone", "day"),
    CONSTRAINT "ExecutionAnalyticsDay_counts_check" CHECK (
      "tasksCompleted" >= 0 AND "habitCheckIns" >= 0 AND "focusSeconds" >= 0 AND
      "approvedPlans" >= 0 AND "goalsCompleted" >= 0 AND "milestonesCompleted" >= 0
    ),
    CONSTRAINT "ExecutionAnalyticsDay_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Task_userId_completedAt_idx" ON "Task" ("userId", "completedAt");
CREATE INDEX "HabitCheckIn_userId_day_idx" ON "HabitCheckIn" ("userId", "day");
CREATE INDEX "FocusSession_userId_endedAt_idx" ON "FocusSession" ("userId", "endedAt");
CREATE INDEX "Goal_userId_completedAt_idx" ON "Goal" ("userId", "completedAt");
CREATE INDEX "GoalMilestone_userId_completedAt_idx" ON "GoalMilestone" ("userId", "completedAt");
