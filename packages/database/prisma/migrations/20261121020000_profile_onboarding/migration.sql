ALTER TABLE "User"
  ADD COLUMN "timezone" TEXT,
  ADD COLUMN "onboardingCompletedAt" TIMESTAMPTZ(3);
