CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'COMPLETED');
CREATE TYPE "TaskPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH');

CREATE TABLE "Project" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "targetAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    "creationFingerprint" TEXT NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "Project_version_check" CHECK ("version" > 0)
);

CREATE TABLE "Task" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "projectId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "dueAt" TIMESTAMPTZ(3),
    "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    "creationFingerprint" TEXT NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "Task_version_check" CHECK ("version" > 0),
    CONSTRAINT "Task_completion_check" CHECK (("status" = 'COMPLETED') = ("completedAt" IS NOT NULL))
);

CREATE INDEX "Project_userId_createdAt_id_idx" ON "Project"("userId", "createdAt", "id");
CREATE INDEX "Task_userId_createdAt_id_idx" ON "Task"("userId", "createdAt", "id");
CREATE INDEX "Task_userId_projectId_idx" ON "Task"("userId", "projectId");

ALTER TABLE "Project" ADD CONSTRAINT "Project_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Task" ADD CONSTRAINT "Task_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Task" ADD CONSTRAINT "Task_userId_projectId_fkey" FOREIGN KEY ("userId", "projectId") REFERENCES "Project"("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
