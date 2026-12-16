CREATE TABLE "StudioEntry" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "payload" JSONB NOT NULL,
  PRIMARY KEY ("userId", "id")
);
