CREATE TYPE "HealthProvider" AS ENUM ('APPLE_HEALTHKIT', 'ANDROID_HEALTH_CONNECT');
CREATE TYPE "HealthProviderPlatform" AS ENUM ('IOS', 'ANDROID');
CREATE TYPE "HealthProviderReadScope" AS ENUM ('SLEEP', 'WEIGHT', 'BODY_FAT');

ALTER TABLE "Device" ADD COLUMN "healthPlatform" "HealthProviderPlatform";
ALTER TABLE "Device" ADD CONSTRAINT "Device_health_platform_check"
    CHECK ("healthPlatform" IS NULL OR "platform" = 'MOBILE');

CREATE TABLE "HealthProviderConsent" (
    "userId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "provider" "HealthProvider" NOT NULL,
    "scopes" "HealthProviderReadScope"[] NOT NULL DEFAULT ARRAY[]::"HealthProviderReadScope"[],
    "version" BIGINT NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HealthProviderConsent_pkey" PRIMARY KEY ("userId", "deviceId", "provider"),
    CONSTRAINT "HealthProviderConsent_deviceId_userId_fkey" FOREIGN KEY ("deviceId", "userId")
        REFERENCES "Device"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HealthProviderConsent_version_check" CHECK ("version" > 0)
);
