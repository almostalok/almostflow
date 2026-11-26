CREATE TABLE "EmailSendConsent" (
    "userId" UUID NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 0,
    "grantedAt" TIMESTAMPTZ(3),
    CONSTRAINT "EmailSendConsent_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "EmailSendConsent_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EmailSendConsent_version_check" CHECK ("version" >= 0)
);

CREATE TABLE "EmailDraftSendApproval" (
    "userId" UUID NOT NULL,
    "draftId" UUID NOT NULL,
    "draftVersion" BIGINT NOT NULL,
    "consentVersion" BIGINT NOT NULL,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "receiptId" UUID UNIQUE,
    "deliveredAt" TIMESTAMPTZ(3),
    CONSTRAINT "EmailDraftSendApproval_pkey" PRIMARY KEY ("userId", "draftId", "draftVersion"),
    CONSTRAINT "EmailDraftSendApproval_userId_draftId_fkey" FOREIGN KEY ("userId", "draftId")
        REFERENCES "EmailDraft"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EmailDraftSendApproval_version_check" CHECK ("draftVersion" > 0 AND "consentVersion" > 0),
    CONSTRAINT "EmailDraftSendApproval_expiry_check" CHECK ("expiresAt" > "approvedAt"),
    CONSTRAINT "EmailDraftSendApproval_receipt_check" CHECK (
        ("receiptId" IS NULL AND "deliveredAt" IS NULL)
        OR ("receiptId" IS NOT NULL AND "deliveredAt" IS NOT NULL
            AND "deliveredAt" >= "approvedAt" AND "deliveredAt" < "expiresAt")
    )
);
