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
