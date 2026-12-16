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

export const creationStages = [
  "Idea",
  "Research",
  "Script",
  "Create",
  "Edit",
  "Scheduled",
  "Published",
] as const;
const shortText = z.string().trim().min(1).max(160);
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const publicationSchema = z
  .strictObject({
    platform: shortText,
    stage: z.enum(creationStages),
    deadline: planDateSchema,
    published: planDateSchema.nullable(),
    link: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(1500)]),
    views: count,
    followers: count,
  })
  .refine((p) => (p.stage === "Published") === !!p.published);
export const studioDataSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("mission"),
    title: shortText,
    why: z.string().trim().max(600),
    start: planDateSchema,
    weeklyTarget: z.int().min(1).max(100),
    evening: timeOfDay,
    nudge: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("idea"),
    title: shortText,
    script: z.string().max(12000),
    outputs: z.array(publicationSchema).min(1).max(12),
  }),
  z.strictObject({
    kind: z.literal("reminder"),
    title: shortText,
    day: planDateSchema,
    time: timeOfDay,
    daily: z.boolean(),
    sound: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("reflection"),
    day: planDateSchema,
    win: shortText,
    change: shortText,
  }),
]);
export const studioWriteSchema = z
  .strictObject({
    id: z.union([z.uuid(), z.literal("mission")]),
    version: count,
    payload: studioDataSchema.nullable(),
  })
  .refine(({ id, payload, version }) =>
    payload
      ? (id === "mission") === (payload.kind === "mission")
      : version > 0 && id !== "mission",
  );
export type StudioData = z.output<typeof studioDataSchema>;
export type StudioEntry = { id: string; version: number; payload: StudioData };
