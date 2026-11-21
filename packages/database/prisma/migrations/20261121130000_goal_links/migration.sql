CREATE TABLE "GoalLink" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "goalId" UUID NOT NULL,
    "taskId" UUID,
    "projectId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "GoalLink_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "GoalLink_ref_check" CHECK (("taskId" IS NOT NULL) <> ("projectId" IS NOT NULL)),
    CONSTRAINT "GoalLink_version_check" CHECK ("version" > 0),
    CONSTRAINT "GoalLink_userId_goalId_fkey" FOREIGN KEY ("userId", "goalId")
        REFERENCES "Goal"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GoalLink_userId_taskId_fkey" FOREIGN KEY ("userId", "taskId")
        REFERENCES "Task"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
        DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT "GoalLink_userId_projectId_fkey" FOREIGN KEY ("userId", "projectId")
        REFERENCES "Project"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION
        DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX "GoalLink_userId_goalId_createdAt_id_idx" ON "GoalLink" ("userId", "goalId", "createdAt", "id");
CREATE INDEX "GoalLink_userId_taskId_idx" ON "GoalLink" ("userId", "taskId");
CREATE INDEX "GoalLink_userId_projectId_idx" ON "GoalLink" ("userId", "projectId");

CREATE UNIQUE INDEX "GoalLink_active_task_key"
    ON "GoalLink" ("userId", "goalId", "taskId") WHERE "taskId" IS NOT NULL AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "GoalLink_active_project_key"
    ON "GoalLink" ("userId", "goalId", "projectId") WHERE "projectId" IS NOT NULL AND "deletedAt" IS NULL;
