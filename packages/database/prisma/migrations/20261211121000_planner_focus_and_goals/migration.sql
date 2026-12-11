ALTER TABLE "FocusSession"
  ADD COLUMN "targetMinutes" INTEGER CHECK ("targetMinutes" BETWEEN 1 AND 240),
  ADD COLUMN "pausedAt" TIMESTAMPTZ(3),
  ADD COLUMN "pausedMs" BIGINT NOT NULL DEFAULT 0 CHECK ("pausedMs" >= 0);

ALTER TABLE "Goal"
  ADD COLUMN "horizon" TEXT CHECK ("horizon" IN ('WEEKLY', 'MONTHLY', 'YEARLY'));
