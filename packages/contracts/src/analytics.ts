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
