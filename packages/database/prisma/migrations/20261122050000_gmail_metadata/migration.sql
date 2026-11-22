CREATE TABLE "GmailMetadataConsent" (
    "userId" UUID NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 0,
    "grantedAt" TIMESTAMPTZ(3),
    "lastRefreshedAt" TIMESTAMPTZ(3),
    CONSTRAINT "GmailMetadataConsent_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "GmailMetadataConsent_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GmailMetadataConsent_version_check" CHECK ("version" >= 0),
    CONSTRAINT "GmailMetadataConsent_refresh_check" CHECK ("lastRefreshedAt" IS NULL OR "grantedAt" IS NOT NULL)
);

CREATE TABLE "GmailMetadataThread" (
    "userId" UUID NOT NULL,
    "threadId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL,
    "messageCount" INTEGER NOT NULL,
    "unread" BOOLEAN NOT NULL,
    CONSTRAINT "GmailMetadataThread_pkey" PRIMARY KEY ("userId", "threadId"),
    CONSTRAINT "GmailMetadataThread_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "GmailMetadataConsent"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GmailMetadataThread_messageCount_check" CHECK ("messageCount" BETWEEN 1 AND 1000)
);

CREATE INDEX "GmailMetadataThread_userId_receivedAt_threadId_idx" ON "GmailMetadataThread"("userId", "receivedAt", "threadId");
