import { z } from "zod";

const id = z.uuid().transform((value) => value.toLowerCase());
const time = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString());
const title = z.string().trim().min(1).max(200);
const description = z.string().max(10_000).nullable();
const taskPriority = z.enum(["LOW", "NORMAL", "HIGH"]);
export const planDateSchema = z.iso
  .date()
  .refine((day) => !day.startsWith("0000"));

const projectFields = {
  title,
  description,
  targetAt: time.nullable(),
};
const taskFields = {
  title,
  description,
  projectId: id.nullable(),
  dueAt: time.nullable(),
  plannedDay: planDateSchema.nullable(),
  estimatedMinutes: z.int().min(1).max(1440).nullable(),
  priority: taskPriority,
};

export const projectCreateSchema = z.strictObject({
  ...projectFields,
  id,
  description: description.optional(),
  targetAt: projectFields.targetAt.optional(),
});
export const taskCreateSchema = z.strictObject({
  ...taskFields,
  id,
  description: description.optional(),
  projectId: taskFields.projectId.optional(),
  dueAt: taskFields.dueAt.optional(),
  plannedDay: taskFields.plannedDay.optional(),
  estimatedMinutes: taskFields.estimatedMinutes.optional(),
  priority: taskPriority.default("NORMAL"),
});
export const projectUpdateSchema = z
  .strictObject(projectFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0);
export const taskUpdateSchema = z
  .strictObject(taskFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0);

const recordMetadata = {
  id,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  version: z.string().regex(/^[1-9][0-9]*$/),
};

export const projectRecordSchema = z.strictObject({
  ...projectFields,
  ...recordMetadata,
});
export const taskRecordSchema = z.strictObject({
  ...taskFields,
  ...recordMetadata,
  status: z.enum(["OPEN", "COMPLETED"]),
  completedAt: z.iso.datetime().nullable(),
});

export type ProjectCreate = z.output<typeof projectCreateSchema>;
export type ProjectUpdate = z.output<typeof projectUpdateSchema>;
export type TaskCreate = z.output<typeof taskCreateSchema>;
export type TaskUpdate = z.output<typeof taskUpdateSchema>;
export type ProjectRecord = z.output<typeof projectRecordSchema>;
export type TaskRecord = z.output<typeof taskRecordSchema>;

export interface ExecutionPage<T> {
  items: T[];
  nextCursor: string | null;
}

export const habitScheduleSchema = z.strictObject({
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  weekdays: z
    .array(z.int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((days) => new Set(days).size === days.length)
    .transform((days) => days.sort((a, b) => a - b)),
});

export const dailyHabitCreateSchema = z.strictObject({
  id,
  name: z.string().trim().min(1).max(120),
  schedule: habitScheduleSchema.optional(),
});

export const dailyHabitCheckInSchema = z.strictObject({ day: z.iso.date() });
export const habitCompletionSchema = z.strictObject({ completed: z.boolean() });

export interface HabitTimetable {
  today: string;
  items: {
    id: string;
    name: string;
    time: string | null;
    weekdays: number[];
    createdDay: string;
    checkedDays: string[];
  }[];
}

export const focusStartSchema = z.strictObject({
  id,
  taskId: id.nullable().default(null),
  targetMinutes: z.int().min(1).max(240).optional(),
});
export const focusPauseSchema = z.strictObject({ paused: z.boolean() });

const blockInstant = time.refine((value) => /^(?!0000)\d{4}-/.test(value));
const calendarSource = z.enum(["WORK", "PERSONAL"]);
const calendarKind = z.enum(["BLOCK", "MEETING", "APPOINTMENT"]);
const blockFields = {
  title: title.refine((value) => !value.includes("\0")),
  taskId: id.nullable(),
  startsAt: blockInstant,
  endsAt: blockInstant,
  source: calendarSource,
  kind: calendarKind,
};
const blockInOrder = ({
  startsAt,
  endsAt,
}: {
  startsAt?: string;
  endsAt?: string;
}) => startsAt === undefined || endsAt === undefined || startsAt < endsAt;

const recurrenceFrequencySchema = z.enum(["DAILY", "WEEKLY"]);
const repeatRuleSchema = z.strictObject({
  frequency: recurrenceFrequencySchema,
  until: planDateSchema.nullable().default(null),
});

export const timeBlockCreateSchema = z
  .strictObject({
    ...blockFields,
    id,
    taskId: blockFields.taskId.optional(),
    source: calendarSource.optional(),
    kind: calendarKind.optional(),
    repeat: repeatRuleSchema.optional(),
  })
  .refine(blockInOrder);

export const timeBlockUpdateSchema = z
  .strictObject(blockFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0)
  .refine(blockInOrder);

export const calendarEventRecordSchema = z
  .strictObject({
    ...blockFields,
    id,
    version: recordMetadata.version,
    completed: z.boolean(),
    recurrence: z
      .strictObject({
        day: planDateSchema,
        frequency: recurrenceFrequencySchema,
        timezone: z.string().min(1),
        until: planDateSchema.nullable(),
        seriesVersion: recordMetadata.version,
      })
      .optional(),
  })
  .refine(blockInOrder);

export const calendarDayRecordSchema = z.strictObject({
  day: planDateSchema,
  timezone: z.string().min(1),
  items: z.array(calendarEventRecordSchema),
});

export const calendarRangeRecordSchema = z.strictObject({
  startDay: planDateSchema,
  timezone: z.string().min(1),
  days: z.array(calendarDayRecordSchema).max(31),
});
export const agendaCompletionSchema = z.strictObject({
  occurrenceDay: planDateSchema.optional(),
  completed: z.boolean(),
});
export type CalendarRangeRecord = z.output<typeof calendarRangeRecordSchema>;
export type AgendaHistory = {
  startDay: string;
  endDay: string;
  days: { day: string; completed: number }[];
};

export type TimeBlockCreate = z.output<typeof timeBlockCreateSchema>;
export type TimeBlockUpdate = z.output<typeof timeBlockUpdateSchema>;
export type CalendarEventRecord = z.output<typeof calendarEventRecordSchema>;
export type CalendarDayRecord = z.output<typeof calendarDayRecordSchema>;
const planVersion = z.int().min(0).max(2_147_483_646);
export const planDraftSchema = z.strictObject({
  version: planVersion,
  items: z
    .array(
      z.strictObject({ taskId: id, plannedMinutes: z.int().min(1).max(1440) }),
    )
    .max(100)
    .refine(
      (items) =>
        new Set(items.map(({ taskId }) => taskId)).size === items.length,
    ),
});
export const planApprovalSchema = z.strictObject({
  version: planVersion.min(1),
});

export const dailyPlanRecordSchema = z.strictObject({
  day: planDateSchema,
  timezone: z.string().min(1),
  version: z.int().min(0),
  approvedAt: z.iso.datetime().nullable(),
  items: z
    .array(
      z.strictObject({
        taskId: id,
        title,
        plannedMinutes: z.int().min(1).max(1440),
      }),
    )
    .max(100),
});
export const todayRecordSchema = z.strictObject({
  day: planDateSchema,
  timezone: z.string().min(1),
  plan: dailyPlanRecordSchema.nullable(),
  dueTasks: z.array(taskRecordSchema).max(50),
  plannedTasks: z.array(taskRecordSchema).max(50),
  hasMoreDueTasks: z.boolean(),
});
export type DailyPlanRecord = z.output<typeof dailyPlanRecordSchema>;
export type TodayRecord = z.output<typeof todayRecordSchema>;
