import { z } from "zod";

const id = z.uuid().transform((value) => value.toLowerCase());
const name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !value.includes("\0"));
const timestamp = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .refine((value) => /^[0-9]{4}-/.test(value) && !value.startsWith("0000"));

export const workoutCreateSchema = z.strictObject({
  id,
  title: name,
  startedAt: timestamp,
});
export const workoutFinishSchema = z.strictObject({ endedAt: timestamp });

const setMetrics = {
  reps: z.int().min(1).max(1000).nullable(),
  loadKg: z.number().min(0).max(10000).multipleOf(0.001).nullable(),
  durationSeconds: z.int().min(1).max(86400).nullable(),
};
export const workoutSetCreateSchema = z
  .strictObject({
    id,
    exerciseName: name,
    reps: setMetrics.reps.default(null),
    loadKg: setMetrics.loadKg.default(null),
    durationSeconds: setMetrics.durationSeconds.default(null),
  })
  .refine(
    (set) =>
      set.reps !== null ||
      set.durationSeconds !== null ||
      (set.loadKg ?? 0) > 0,
  );

export const workoutSetSchema = z.strictObject({
  id,
  exerciseName: name,
  position: z.int().min(1).max(200),
  ...setMetrics,
});

export const workoutSessionSchema = z.strictObject({
  id,
  title: name,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  status: z.enum(["IN_PROGRESS", "COMPLETED"]),
  sets: z.array(workoutSetSchema).max(200),
});

export const workoutHistorySchema = z.strictObject({
  items: z.array(workoutSessionSchema).max(50),
  nextCursor: z.string().nullable(),
});

export type WorkoutSet = z.output<typeof workoutSetSchema>;
export type WorkoutSession = z.output<typeof workoutSessionSchema>;
export type WorkoutHistory = z.output<typeof workoutHistorySchema>;

const version = z.string().regex(/^[1-9][0-9]*$/);
const healthDay = z.iso.date().refine((value) => !value.startsWith("0000"));
const servingDescription = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !value.includes("\0"));
const macro = z.number().min(0).max(1000).multipleOf(0.001);
export const nutrientFields = [
  "energyKcal",
  "proteinGrams",
  "carbsGrams",
  "fatGrams",
  "fiberGrams",
] as const;
const nutrientInputSchema = z.strictObject({
  energyKcal: z.number().min(0).max(10000).multipleOf(0.001),
  proteinGrams: macro,
  carbsGrams: macro,
  fatGrams: macro,
  fiberGrams: macro,
});
const nutrientTotalSchema = z.strictObject({
  energyKcal: z.number().nonnegative(),
  proteinGrams: z.number().nonnegative(),
  carbsGrams: z.number().nonnegative(),
  fatGrams: z.number().nonnegative(),
  fiberGrams: z.number().nonnegative(),
});
const foodFields = {
  title: name,
  servingDescription,
  nutrients: nutrientInputSchema,
};
export const foodCreateSchema = z.strictObject({ id, ...foodFields });
export const foodUpdateSchema = z
  .strictObject(foodFields)
  .partial()
  .refine((input) => Object.keys(input).length > 0);
export const foodRecordSchema = z.strictObject({ id, ...foodFields, version });
export const foodHistorySchema = z.strictObject({
  items: z.array(foodRecordSchema).max(100),
  nextCursor: z.string().nullable(),
});

const mealFields = {
  id,
  foodId: id,
  day: healthDay,
  mealType: z.enum(["BREAKFAST", "LUNCH", "DINNER", "SNACK"]),
  servings: z.number().min(0.001).max(1000).multipleOf(0.001),
};
export const mealCreateSchema = z.strictObject(mealFields);
export const mealRecordSchema = z.strictObject({
  ...mealFields,
  version,
  snapshot: z.strictObject(foodFields),
  totals: nutrientTotalSchema,
});
export const nutritionDayQuerySchema = z.strictObject({ day: healthDay });
export const nutritionDayRecordSchema = z.strictObject({
  day: healthDay,
  items: z.array(mealRecordSchema).max(200),
  totals: nutrientTotalSchema,
});
export type Nutrients = z.output<typeof nutrientInputSchema>;
export type FoodRecord = z.output<typeof foodRecordSchema>;
export type FoodHistory = z.output<typeof foodHistorySchema>;
export type MealRecord = z.output<typeof mealRecordSchema>;
export type NutritionDayRecord = z.output<typeof nutritionDayRecordSchema>;

const waterFields = {
  id,
  milliliters: z.int().min(1).max(10000),
  loggedAt: timestamp,
};
const sleepFields = { id, startedAt: timestamp, endedAt: timestamp };
export const waterCreateSchema = z.strictObject(waterFields);
export const sleepCreateSchema = z
  .strictObject(sleepFields)
  .refine(
    ({ startedAt, endedAt }) =>
      Date.parse(endedAt) - Date.parse(startedAt) >= 1000,
  );
export const waterRecordSchema = z.strictObject({ ...waterFields, version });
export const sleepRecordSchema = z.strictObject({
  ...sleepFields,
  version,
  durationSeconds: z.int().min(1),
});
export const healthDayQuerySchema = z.strictObject({ day: healthDay });
export const waterDayRecordSchema = z.strictObject({
  day: healthDay,
  items: z.array(waterRecordSchema),
  totalMilliliters: z.int().nonnegative(),
});
export const sleepDayRecordSchema = z.strictObject({
  day: healthDay,
  items: z.array(sleepRecordSchema),
  totalSeconds: z.int().nonnegative(),
});
export type WaterRecord = z.output<typeof waterRecordSchema>;
export type SleepRecord = z.output<typeof sleepRecordSchema>;
export type WaterDayRecord = z.output<typeof waterDayRecordSchema>;
export type SleepDayRecord = z.output<typeof sleepDayRecordSchema>;

const bodyMeasurementKind = z.enum(["WEIGHT", "WAIST", "BODY_FAT"]);
const bodyMeasurementUnit = z.enum(["kg", "cm", "%"]);
const maxBodyMeasurementValue = { WEIGHT: 1000, WAIST: 1000, BODY_FAT: 100 };
export const bodyMeasurementUnits = {
  WEIGHT: "kg",
  WAIST: "cm",
  BODY_FAT: "%",
} as const;
const bodyMeasurementFields = {
  id,
  kind: bodyMeasurementKind,
  value: z.number().positive().multipleOf(0.001),
  measuredAt: timestamp,
};
export const bodyMeasurementCreateSchema = z
  .strictObject(bodyMeasurementFields)
  .refine(({ kind, value }) => value <= maxBodyMeasurementValue[kind]);
export const bodyMeasurementRecordSchema = z
  .strictObject({
    ...bodyMeasurementFields,
    unit: bodyMeasurementUnit,
    version,
  })
  .refine(
    ({ kind, unit, value }) =>
      unit === bodyMeasurementUnits[kind] &&
      value <= maxBodyMeasurementValue[kind],
  );

const bodyMeasurementDates = { from: healthDay, to: healthDay };
export const bodyMeasurementQuerySchema = z
  .strictObject({
    kind: bodyMeasurementKind,
    ...bodyMeasurementDates,
  })
  .refine(({ from, to }) => {
    const difference =
      Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z");
    return difference >= 0 && difference <= 92 * 86_400_000;
  });
export const bodyMeasurementHistorySchema = z
  .strictObject({
    kind: bodyMeasurementKind,
    unit: bodyMeasurementUnit,
    ...bodyMeasurementDates,
    items: z.array(bodyMeasurementRecordSchema),
    change: z.number().multipleOf(0.001).nullable(),
  })
  .refine(
    ({ kind, unit, items }) =>
      unit === bodyMeasurementUnits[kind] &&
      items.every((item) => item.kind === kind),
  );

export type BodyMeasurementKind = z.output<typeof bodyMeasurementKind>;
export type BodyMeasurementRecord = z.output<
  typeof bodyMeasurementRecordSchema
>;
export type BodyMeasurementHistory = z.output<
  typeof bodyMeasurementHistorySchema
>;

export const healthProviderSchema = z.enum([
  "APPLE_HEALTHKIT",
  "ANDROID_HEALTH_CONNECT",
]);
export const healthProviderReadScopeSchema = z.enum([
  "SLEEP",
  "WEIGHT",
  "BODY_FAT",
]);
const healthProviderScopes = z
  .array(healthProviderReadScopeSchema)
  .max(3)
  .refine((scopes) => new Set(scopes).size === scopes.length);
const consentVersion = z
  .string()
  .refine(
    (value) =>
      /^(?:0|[1-9][0-9]{0,18})$/.test(value) &&
      BigInt(value) <= 9_223_372_036_854_775_807n,
  );
export const healthProviderConsentSchema = z.strictObject({
  version: consentVersion,
  scopes: healthProviderScopes,
});
export const healthProviderCapabilitySchema = z.strictObject({
  provider: healthProviderSchema,
  platform: z.enum(["IOS", "ANDROID"]),
  availability: z.enum([
    "DISABLED",
    "PLATFORM_UNSUPPORTED",
    "FIXTURE_UNAVAILABLE",
    "FIXTURE_AVAILABLE",
  ]),
  supportedReadScopes: healthProviderScopes,
  osReadPermission: z.enum([
    "NOT_CHECKED",
    "NOT_OBSERVABLE",
    "RUNTIME_CHECK_REQUIRED",
    "FIXTURE_DENIED",
  ]),
  importEnabled: z.literal(false),
  consent: healthProviderConsentSchema,
});
export const healthProviderCapabilitiesSchema = z.strictObject({
  providers: z.array(healthProviderCapabilitySchema).length(2),
});
export type HealthProvider = z.output<typeof healthProviderSchema>;
export type HealthProviderReadScope = z.output<
  typeof healthProviderReadScopeSchema
>;
export type HealthProviderConsent = z.output<
  typeof healthProviderConsentSchema
>;
export type HealthProviderCapability = z.output<
  typeof healthProviderCapabilitySchema
>;
export type HealthProviderCapabilities = z.output<
  typeof healthProviderCapabilitiesSchema
>;
