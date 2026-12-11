import { z } from "zod";
import { planDateSchema } from "./execution.js";

export const analyticsPeriodSchema = z.enum(["daily", "weekly", "monthly"]);
export const analyticsRebuildSchema = z.strictObject({
  period: analyticsPeriodSchema,
  day: planDateSchema,
});

const count = z.int().nonnegative();
export const analyticsMetricsSchema = z.strictObject({
  tasksCompleted: count,
  habitCheckIns: count,
  focusSeconds: count,
  approvedPlans: count,
  goalsCompleted: count,
  milestonesCompleted: count,
});

export const analyticsDaySchema = analyticsMetricsSchema.extend({
  day: planDateSchema,
});

export const analyticsReportSchema = z.strictObject({
  period: analyticsPeriodSchema,
  timezone: z.string().min(1),
  fromDay: planDateSchema,
  toDay: planDateSchema,
  days: z.array(analyticsDaySchema),
  totals: analyticsMetricsSchema,
  rebuiltAt: z.iso.datetime().nullable(),
});

export type AnalyticsPeriod = z.output<typeof analyticsPeriodSchema>;
export type AnalyticsMetrics = z.output<typeof analyticsMetricsSchema>;
export type AnalyticsDay = z.output<typeof analyticsDaySchema>;
export type AnalyticsReport = z.output<typeof analyticsReportSchema>;

export const screenKindSchema = z.enum(["LAPTOP", "PHONE"]);
const usageApp = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !value.includes("\0")),
  seconds: z.int().positive().max(90000),
});
export const screenUploadSchema = z
  .strictObject({
    deviceId: z.uuid(),
    kind: screenKindSchema,
    day: planDateSchema,
    capturedAt: z.iso.datetime(),
    apps: z.array(usageApp).max(250),
  })
  .refine(
    ({ apps }) =>
      new Set(apps.map(({ name }) => name)).size === apps.length &&
      apps.reduce((total, { seconds }) => total + seconds, 0) <= 90000,
  );
export type ScreenUsage = z.output<typeof screenUploadSchema>;

export const weeklyResetSchema = z.strictObject({
  priority: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((value) => !value.includes("\0")),
  taskIds: z
    .array(z.uuid())
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type WeeklyReset = z.output<typeof weeklyResetSchema>;
