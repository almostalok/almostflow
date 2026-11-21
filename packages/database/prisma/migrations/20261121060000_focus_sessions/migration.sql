CREATE TABLE "FocusSession" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "taskId" UUID,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(3),
    CONSTRAINT "FocusSession_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "FocusSession_clock_check" CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt"),
    CONSTRAINT "FocusSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FocusSession_userId_taskId_fkey" FOREIGN KEY ("userId", "taskId") REFERENCES "Task"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX "FocusSession_one_active" ON "FocusSession" ("userId") WHERE "endedAt" IS NULL;
CREATE INDEX "FocusSession_userId_startedAt_idx" ON "FocusSession"("userId", "startedAt");
CREATE INDEX "FocusSession_userId_taskId_idx" ON "FocusSession"("userId", "taskId");
