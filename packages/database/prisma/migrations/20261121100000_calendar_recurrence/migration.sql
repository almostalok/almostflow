ALTER TABLE "TimeBlock"
    ADD COLUMN "recurrenceFrequency" TEXT,
    ADD COLUMN "recurrenceTimezone" TEXT,
    ADD COLUMN "recurrenceUntil" DATE,
    ADD CONSTRAINT "TimeBlock_recurrence_check" CHECK (
        ("recurrenceFrequency" IS NULL AND "recurrenceTimezone" IS NULL AND "recurrenceUntil" IS NULL)
        OR ("recurrenceFrequency" IS NOT NULL AND "recurrenceFrequency" IN ('DAILY', 'WEEKLY')
            AND "recurrenceTimezone" IS NOT NULL AND "endsAt" - "startsAt" <= interval '24 hours')
    );

CREATE INDEX "Task_userId_dueAt_id_idx" ON "Task" ("userId", "dueAt", "id");

CREATE TABLE "TimeBlockException" (
    "userId" UUID NOT NULL,
    "blockId" UUID NOT NULL,
    "originalDay" DATE NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "taskId" UUID,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL,
    CONSTRAINT "TimeBlockException_pkey" PRIMARY KEY ("userId", "blockId", "originalDay"),
    CONSTRAINT "TimeBlockException_version_check" CHECK ("version" > 1),
    CONSTRAINT "TimeBlockException_override_check" CHECK (
        "cancelled" OR ("title" IS NOT NULL AND "startsAt" IS NOT NULL
          AND "endsAt" IS NOT NULL AND "startsAt" < "endsAt")
    ),
    CONSTRAINT "TimeBlockException_userId_blockId_fkey" FOREIGN KEY ("userId", "blockId")
        REFERENCES "TimeBlock" ("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TimeBlockException_userId_taskId_fkey" FOREIGN KEY ("userId", "taskId")
        REFERENCES "Task" ("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
        DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX "TimeBlockException_userId_startsAt_endsAt_idx"
    ON "TimeBlockException" ("userId", "startsAt", "endsAt");
CREATE INDEX "TimeBlockException_userId_taskId_idx"
    ON "TimeBlockException" ("userId", "taskId");
