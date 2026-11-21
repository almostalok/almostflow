CREATE TABLE "DailyPlan" (
    "userId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "timezone" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approvedAt" TIMESTAMPTZ(3),
    CONSTRAINT "DailyPlan_pkey" PRIMARY KEY ("userId", "day"),
    CONSTRAINT "DailyPlan_version_check" CHECK ("version" > 0),
    CONSTRAINT "DailyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "DailyPlanItem" (
    "userId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "taskId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "plannedMinutes" INTEGER NOT NULL,
    CONSTRAINT "DailyPlanItem_pkey" PRIMARY KEY ("userId", "day", "taskId"),
    CONSTRAINT "DailyPlanItem_userId_day_position_key" UNIQUE ("userId", "day", "position"),
    CONSTRAINT "DailyPlanItem_minutes_check" CHECK ("plannedMinutes" BETWEEN 1 AND 1440),
    CONSTRAINT "DailyPlanItem_position_check" CHECK ("position" > 0),
    CONSTRAINT "DailyPlanItem_userId_day_fkey" FOREIGN KEY ("userId", "day") REFERENCES "DailyPlan"("userId", "day") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyPlanItem_userId_taskId_fkey" FOREIGN KEY ("userId", "taskId") REFERENCES "Task"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX "DailyPlanItem_userId_taskId_idx" ON "DailyPlanItem"("userId", "taskId");
