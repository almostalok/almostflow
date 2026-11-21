CREATE TABLE "WorkoutSession" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),
    CONSTRAINT "WorkoutSession_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "WorkoutSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WorkoutSession_chronology_check" CHECK ("endedAt" IS NULL OR "endedAt" > "startedAt")
);

CREATE TABLE "WorkoutSet" (
    "userId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "exerciseName" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "reps" INTEGER,
    "loadKg" DECIMAL(8,3),
    "durationSeconds" INTEGER,
    CONSTRAINT "WorkoutSet_pkey" PRIMARY KEY ("userId", "sessionId", "id"),
    CONSTRAINT "WorkoutSet_userId_sessionId_fkey" FOREIGN KEY ("userId", "sessionId") REFERENCES "WorkoutSession"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WorkoutSet_position_check" CHECK ("position" BETWEEN 1 AND 200),
    CONSTRAINT "WorkoutSet_reps_check" CHECK ("reps" IS NULL OR "reps" BETWEEN 1 AND 1000),
    CONSTRAINT "WorkoutSet_load_check" CHECK ("loadKg" IS NULL OR "loadKg" BETWEEN 0 AND 10000),
    CONSTRAINT "WorkoutSet_duration_check" CHECK ("durationSeconds" IS NULL OR "durationSeconds" BETWEEN 1 AND 86400),
    CONSTRAINT "WorkoutSet_metric_check" CHECK ("reps" IS NOT NULL OR "durationSeconds" IS NOT NULL OR COALESCE("loadKg", 0) > 0)
);

CREATE INDEX "WorkoutSession_userId_startedAt_id_idx" ON "WorkoutSession"("userId", "startedAt", "id");
CREATE UNIQUE INDEX "WorkoutSet_userId_sessionId_position_key" ON "WorkoutSet"("userId", "sessionId", "position");
