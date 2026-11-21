import { z } from "zod";
import { planDateSchema } from "./execution.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !value.includes("\0"));
const targetDate = planDateSchema.nullable();
const category = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => !value.includes("\0"))
  .nullable();

export const goalCreateSchema = z.strictObject({
  id,
  title,
  category: category.optional(),
  targetDate: targetDate.optional(),
});

export const goalUpdateSchema = z
  .strictObject({ title, category, targetDate })
  .partial()
  .refine((value) => Object.keys(value).length > 0);

export const milestoneCreateSchema = z.strictObject({
  id,
  title,
  targetDate: targetDate.optional(),
});

export const milestoneUpdateSchema = z
  .strictObject({ title, targetDate })
  .partial()
  .refine((value) => Object.keys(value).length > 0);

const progressFields = {
  id,
  title,
  targetDate,
  status: z.enum(["OPEN", "COMPLETED"]),
  completedAt: z.iso.datetime().nullable(),
  version: z.string().regex(/^[1-9][0-9]*$/),
};

export const goalRecordSchema = z.strictObject({
  ...progressFields,
  category,
  milestoneCount: z.int().nonnegative(),
  completedMilestoneCount: z.int().nonnegative(),
});

export const milestoneRecordSchema = z.strictObject({
  ...progressFields,
  goalId: id,
  position: z.int().positive(),
});

export type GoalCreate = z.output<typeof goalCreateSchema>;
export type GoalUpdate = z.output<typeof goalUpdateSchema>;
export type GoalRecord = z.output<typeof goalRecordSchema>;
export type MilestoneCreate = z.output<typeof milestoneCreateSchema>;
export type MilestoneUpdate = z.output<typeof milestoneUpdateSchema>;
export type MilestoneRecord = z.output<typeof milestoneRecordSchema>;
