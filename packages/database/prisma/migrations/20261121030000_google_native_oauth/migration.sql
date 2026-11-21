CREATE TABLE "GoogleNativeAttempt" (
    "stateDigest" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "clientState" TEXT NOT NULL,
    "clientChallenge" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "GoogleNativeAttempt_pkey" PRIMARY KEY ("stateDigest")
);

CREATE TABLE "GoogleNativeExchange" (
    "codeDigest" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "clientChallenge" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "GoogleNativeExchange_pkey" PRIMARY KEY ("codeDigest")
);

CREATE INDEX "GoogleNativeAttempt_expiresAt_idx" ON "GoogleNativeAttempt"("expiresAt");
CREATE INDEX "GoogleNativeExchange_expiresAt_idx" ON "GoogleNativeExchange"("expiresAt");
