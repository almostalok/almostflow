CREATE TYPE "NutritionMealType" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK');

CREATE TABLE "NutritionFood" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "servingDescription" TEXT NOT NULL,
    "energyKcal" DECIMAL(8,3) NOT NULL,
    "proteinGrams" DECIMAL(7,3) NOT NULL,
    "carbsGrams" DECIMAL(7,3) NOT NULL,
    "fatGrams" DECIMAL(7,3) NOT NULL,
    "fiberGrams" DECIMAL(7,3) NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creationFingerprint" TEXT NOT NULL,
    CONSTRAINT "NutritionFood_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "NutritionFood_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NutritionFood_version_check" CHECK ("version" > 0),
    CONSTRAINT "NutritionFood_nutrients_check" CHECK (
      "energyKcal" BETWEEN 0 AND 10000 AND "proteinGrams" BETWEEN 0 AND 1000
      AND "carbsGrams" BETWEEN 0 AND 1000 AND "fatGrams" BETWEEN 0 AND 1000
      AND "fiberGrams" BETWEEN 0 AND 1000
    )
);

CREATE TABLE "NutritionMeal" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "foodId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "mealType" "NutritionMealType" NOT NULL,
    "servings" DECIMAL(7,3) NOT NULL,
    "title" TEXT NOT NULL,
    "servingDescription" TEXT NOT NULL,
    "energyKcal" DECIMAL(8,3) NOT NULL,
    "proteinGrams" DECIMAL(7,3) NOT NULL,
    "carbsGrams" DECIMAL(7,3) NOT NULL,
    "fatGrams" DECIMAL(7,3) NOT NULL,
    "fiberGrams" DECIMAL(7,3) NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    CONSTRAINT "NutritionMeal_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "NutritionMeal_userId_foodId_fkey" FOREIGN KEY ("userId", "foodId") REFERENCES "NutritionFood"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NutritionMeal_version_check" CHECK ("version" > 0),
    CONSTRAINT "NutritionMeal_servings_check" CHECK ("servings" BETWEEN 0.001 AND 1000),
    CONSTRAINT "NutritionMeal_nutrients_check" CHECK (
      "energyKcal" BETWEEN 0 AND 10000 AND "proteinGrams" BETWEEN 0 AND 1000
      AND "carbsGrams" BETWEEN 0 AND 1000 AND "fatGrams" BETWEEN 0 AND 1000
      AND "fiberGrams" BETWEEN 0 AND 1000
    )
);

CREATE INDEX "NutritionFood_userId_createdAt_id_idx" ON "NutritionFood"("userId", "createdAt", "id");
CREATE INDEX "NutritionMeal_userId_day_mealType_createdAt_id_idx" ON "NutritionMeal"("userId", "day", "mealType", "createdAt", "id");
CREATE INDEX "NutritionMeal_userId_foodId_idx" ON "NutritionMeal"("userId", "foodId");
