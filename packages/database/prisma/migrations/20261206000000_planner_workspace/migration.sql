BEGIN;
ALTER TABLE "Task"
  ADD COLUMN "plannedDay" DATE,
  ADD COLUMN "estimatedMinutes" INTEGER CHECK ("estimatedMinutes" BETWEEN 1 AND 1440);
CREATE INDEX "Task_userId_plannedDay_id_idx" ON "Task" ("userId", "plannedDay", "id");

CREATE OR REPLACE FUNCTION task_sync_record(task "Task") RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN task."deletedAt" IS NULL THEN jsonb_build_object(
    'id', task."id", 'projectId', task."projectId", 'title', task."title",
    'description', task."description", 'priority', task."priority", 'status', task."status",
    'createdAt', task_sync_timestamp(task."createdAt"), 'updatedAt', task_sync_timestamp(task."updatedAt"),
    'dueAt', task_sync_timestamp(task."dueAt"), 'completedAt', task_sync_timestamp(task."completedAt"),
    'version', task."version"::text,
    'plannedDay', to_char(task."plannedDay", 'YYYY-MM-DD'), 'estimatedMinutes', task."estimatedMinutes"
  ) END
$$;

WITH upcoming AS (
  SELECT DISTINCT ON (item."userId", item."taskId")
    item."userId", item."taskId", item."day", item."plannedMinutes"
  FROM "DailyPlanItem" item
  JOIN "DailyPlan" plan USING ("userId", "day")
  JOIN "User" account ON account."id" = item."userId"
  WHERE plan."approvedAt" IS NOT NULL
    AND item."day" >= (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(account."timezone", 'UTC'))::date
  ORDER BY item."userId", item."taskId", item."day"
)
UPDATE "Task" task
SET "plannedDay" = upcoming."day", "estimatedMinutes" = upcoming."plannedMinutes",
    "version" = task."version" + 1, "updatedAt" = CURRENT_TIMESTAMP
FROM upcoming
WHERE task."userId" = upcoming."userId" AND task."id" = upcoming."taskId"
  AND task."status" = 'OPEN' AND task."deletedAt" IS NULL;

ALTER TABLE "TimeBlock"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'PERSONAL' CHECK ("source" IN ('WORK', 'PERSONAL')),
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'BLOCK' CHECK ("kind" IN ('BLOCK', 'MEETING', 'APPOINTMENT'));
ALTER TABLE "TimeBlockException"
  ADD COLUMN "source" TEXT CHECK ("source" IN ('WORK', 'PERSONAL')),
  ADD COLUMN "kind" TEXT CHECK ("kind" IN ('BLOCK', 'MEETING', 'APPOINTMENT'));

CREATE TABLE "TimeBlockCompletion" (
  "userId" UUID NOT NULL,
  "blockId" UUID NOT NULL,
  "occurrenceKey" TEXT NOT NULL,
  "scheduledDay" DATE NOT NULL,
  "completedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TimeBlockCompletion_pkey" PRIMARY KEY ("userId", "blockId", "occurrenceKey"),
  CONSTRAINT "TimeBlockCompletion_userId_blockId_fkey" FOREIGN KEY ("userId", "blockId")
    REFERENCES "TimeBlock" ("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TimeBlockCompletion_userId_scheduledDay_idx" ON "TimeBlockCompletion" ("userId", "scheduledDay");
COMMIT;
