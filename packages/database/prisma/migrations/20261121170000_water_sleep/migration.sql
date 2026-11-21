CREATE TABLE "WaterLog" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "milliliters" INTEGER NOT NULL,
    "loggedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    CONSTRAINT "WaterLog_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "WaterLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WaterLog_milliliters_check" CHECK ("milliliters" BETWEEN 1 AND 10000),
    CONSTRAINT "WaterLog_version_check" CHECK ("version" > 0)
);

CREATE TABLE "SleepLog" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    CONSTRAINT "SleepLog_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "SleepLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SleepLog_duration_check" CHECK ("endedAt" >= "startedAt" + INTERVAL '1 second'),
    CONSTRAINT "SleepLog_version_check" CHECK ("version" > 0)
);

CREATE INDEX "WaterLog_userId_loggedAt_id_idx" ON "WaterLog"("userId", "loggedAt", "id");
CREATE INDEX "SleepLog_userId_endedAt_id_idx" ON "SleepLog"("userId", "endedAt", "id");
