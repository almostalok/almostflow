CREATE TYPE "BodyMeasurementKind" AS ENUM ('WEIGHT', 'WAIST', 'BODY_FAT');

CREATE TABLE "BodyMeasurement" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "BodyMeasurementKind" NOT NULL,
    "value" DECIMAL(7,3) NOT NULL,
    "measuredAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "version" BIGINT NOT NULL DEFAULT 1,
    CONSTRAINT "BodyMeasurement_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "BodyMeasurement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BodyMeasurement_value_check" CHECK (
      "value" > 0 AND
      (("kind" = 'BODY_FAT' AND "value" <= 100) OR ("kind" IN ('WEIGHT', 'WAIST') AND "value" <= 1000))
    ),
    CONSTRAINT "BodyMeasurement_version_check" CHECK ("version" > 0)
);

CREATE INDEX "BodyMeasurement_userId_kind_measuredAt_id_idx"
    ON "BodyMeasurement"("userId", "kind", "measuredAt", "id");
