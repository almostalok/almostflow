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
