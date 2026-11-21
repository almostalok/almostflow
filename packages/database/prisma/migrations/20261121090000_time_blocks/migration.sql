CREATE TABLE "TimeBlock" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "taskId" UUID,
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    "creationFingerprint" TEXT NOT NULL,

    CONSTRAINT "TimeBlock_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "TimeBlock_interval_check" CHECK ("startsAt" < "endsAt"),
    CONSTRAINT "TimeBlock_version_check" CHECK ("version" > 0)
);

CREATE INDEX "TimeBlock_userId_startsAt_endsAt_id_idx"
    ON "TimeBlock"("userId", "startsAt", "endsAt", "id");
CREATE INDEX "TimeBlock_userId_taskId_idx" ON "TimeBlock"("userId", "taskId");

ALTER TABLE "TimeBlock"
    ADD CONSTRAINT "TimeBlock_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TimeBlock"
    ADD CONSTRAINT "TimeBlock_userId_taskId_fkey" FOREIGN KEY ("userId", "taskId")
    REFERENCES "Task"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
    DEFERRABLE INITIALLY DEFERRED;
