CREATE TABLE "EmailDraft" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "recipients" TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "version" BIGINT NOT NULL DEFAULT 1,
    "creationFingerprint" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    CONSTRAINT "EmailDraft_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "EmailDraft_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EmailDraft_version_check" CHECK ("version" > 0),
    CONSTRAINT "EmailDraft_recipients_check" CHECK (cardinality("recipients") <= 20),
    CONSTRAINT "EmailDraft_subject_check" CHECK (char_length("subject") <= 200),
    CONSTRAINT "EmailDraft_body_check" CHECK (char_length("body") <= 16000),
    CONSTRAINT "EmailDraft_tombstone_check" CHECK (
        ("deletedAt" IS NULL AND "creationFingerprint" IS NOT NULL)
        OR ("deletedAt" IS NOT NULL AND "creationFingerprint" IS NULL
            AND cardinality("recipients") = 0 AND "subject" = '' AND "body" = '')
    )
);

CREATE INDEX "EmailDraft_userId_updatedAt_id_idx" ON "EmailDraft"("userId", "updatedAt", "id");
