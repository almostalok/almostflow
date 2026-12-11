ALTER TABLE "DailyHabit"
  ADD COLUMN "scheduledTime" TEXT CHECK ("scheduledTime" ~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$'),
  ADD COLUMN "weekdays" INTEGER[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5, 6, 7]
    CHECK (cardinality("weekdays") BETWEEN 1 AND 7 AND "weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]);
