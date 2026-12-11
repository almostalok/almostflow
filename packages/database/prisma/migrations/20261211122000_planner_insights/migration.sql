CREATE TABLE "ScreenUsageDay" (
  "userId" UUID NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "deviceId" UUID NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('LAPTOP', 'PHONE')),
  "day" DATE NOT NULL,
  "capturedAt" TIMESTAMPTZ(3) NOT NULL,
  "apps" JSONB NOT NULL,
  PRIMARY KEY ("userId", "kind", "deviceId", "day")
);
CREATE INDEX "ScreenUsageDay_userId_day_idx" ON "ScreenUsageDay" ("userId", "day");

CREATE TABLE "WeeklyReset" (
  "userId" UUID NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
  "week" DATE NOT NULL,
  "priority" TEXT NOT NULL,
  "taskIds" UUID[] NOT NULL,
  PRIMARY KEY ("userId", "week")
);
