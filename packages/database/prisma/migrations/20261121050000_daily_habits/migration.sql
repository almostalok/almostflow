CREATE TABLE "DailyHabit" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMPTZ(3),
    CONSTRAINT "DailyHabit_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "DailyHabit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "HabitCheckIn" (
    "userId" UUID NOT NULL,
    "habitId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HabitCheckIn_pkey" PRIMARY KEY ("userId", "habitId", "day"),
    CONSTRAINT "HabitCheckIn_userId_habitId_fkey" FOREIGN KEY ("userId", "habitId") REFERENCES "DailyHabit"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
