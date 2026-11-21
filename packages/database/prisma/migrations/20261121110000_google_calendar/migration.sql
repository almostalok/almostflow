CREATE TABLE "GoogleCalendarConnection" (
    "userId" UUID PRIMARY KEY,
    "generation" UUID NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "cursor" TEXT,
    "refreshToken" TEXT NOT NULL,
    "connectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncedAt" TIMESTAMPTZ(3),
    CONSTRAINT "GoogleCalendarConnection_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "GoogleCalendarEvent" (
    "userId" UUID NOT NULL,
    "id" TEXT NOT NULL,
    "event" JSONB NOT NULL,
    CONSTRAINT "GoogleCalendarEvent_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "GoogleCalendarEvent_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "GoogleCalendarConnection" ("userId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "GoogleCalendarConsent" (
    "userId" UUID PRIMARY KEY,
    "sessionId" UUID NOT NULL,
    "stateHash" TEXT NOT NULL UNIQUE,
    "bindingHash" TEXT NOT NULL,
    "verifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    CONSTRAINT "GoogleCalendarConsent_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GoogleCalendarConsent_sessionId_fkey" FOREIGN KEY ("sessionId")
        REFERENCES "Session" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "GoogleCalendarConsent_sessionId_idx" ON "GoogleCalendarConsent" ("sessionId");
