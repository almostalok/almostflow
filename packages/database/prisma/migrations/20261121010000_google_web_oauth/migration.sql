CREATE TABLE "GoogleWebAttempt" (
    "stateDigest" TEXT NOT NULL,
    "bindingDigest" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "GoogleWebAttempt_pkey" PRIMARY KEY ("stateDigest")
);

CREATE INDEX "GoogleWebAttempt_expiresAt_idx" ON "GoogleWebAttempt"("expiresAt");
