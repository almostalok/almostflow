CREATE TABLE "FollowUpReminder" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "draftId" UUID NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "originalDueAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    CONSTRAINT "FollowUpReminder_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "FollowUpReminder_userId_draftId_fkey" FOREIGN KEY ("userId", "draftId")
        REFERENCES "EmailDraft"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FollowUpReminder_version_check" CHECK ("version" > 0)
);

CREATE INDEX "FollowUpReminder_userId_dueAt_id_idx" ON "FollowUpReminder"("userId", "dueAt", "id");
CREATE INDEX "FollowUpReminder_userId_draftId_idx" ON "FollowUpReminder"("userId", "draftId");
