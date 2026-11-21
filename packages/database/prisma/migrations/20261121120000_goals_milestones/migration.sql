CREATE TABLE "Goal" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT,
    "targetDate" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "completedFromVersion" BIGINT,
    "version" BIGINT NOT NULL DEFAULT 1,
    "creationFingerprint" TEXT NOT NULL,

    CONSTRAINT "Goal_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "Goal_version_check" CHECK ("version" > 0),
    CONSTRAINT "Goal_completion_check" CHECK (
        ("completedAt" IS NULL AND "completedFromVersion" IS NULL)
        OR ("completedAt" IS NOT NULL AND "completedFromVersion" IS NOT NULL
            AND "completedFromVersion" > 0 AND "completedFromVersion" < "version")
    ),
    CONSTRAINT "Goal_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Goal_userId_createdAt_id_idx" ON "Goal" ("userId", "createdAt", "id");

CREATE TABLE "GoalMilestone" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "goalId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "targetDate" DATE,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "completedFromVersion" BIGINT,
    "version" BIGINT NOT NULL DEFAULT 1,
    "creationFingerprint" TEXT NOT NULL,

    CONSTRAINT "GoalMilestone_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "GoalMilestone_position_check" CHECK ("position" > 0),
    CONSTRAINT "GoalMilestone_version_check" CHECK ("version" > 0),
    CONSTRAINT "GoalMilestone_completion_check" CHECK (
        ("completedAt" IS NULL AND "completedFromVersion" IS NULL)
        OR ("completedAt" IS NOT NULL AND "completedFromVersion" IS NOT NULL
            AND "completedFromVersion" > 0 AND "completedFromVersion" < "version")
    ),
    CONSTRAINT "GoalMilestone_userId_goalId_fkey" FOREIGN KEY ("userId", "goalId")
        REFERENCES "Goal"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GoalMilestone_userId_goalId_position_key"
    ON "GoalMilestone" ("userId", "goalId", "position");
