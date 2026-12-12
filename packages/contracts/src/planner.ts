import type {
  CalendarDayRecord,
  CalendarEventRecord,
  CalendarRangeRecord,
  TaskRecord,
  TodayRecord,
} from "./execution.js";

function parts(value: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(
    formatter.formatToParts(value).map(({ type, value }) => [type, value]),
  );
}

export function calendarDateTime(value: Date, timeZone: string) {
  const { year, month, day, hour, minute } = parts(value, timeZone);
  return `${year.padStart(4, "0")}-${month}-${day}T${hour}:${minute}`;
}

export function calendarDay(value: Date, timeZone: string) {
  return calendarDateTime(value, timeZone).slice(0, 10);
}

export function shiftCalendarDay(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().split("T")[0];
}

export const starterHabits = [
  { name: "Drink water", time: "07:00" },
  { name: "Go for a walk", time: "08:00" },
  { name: "Plan tomorrow", time: "20:30" },
] as const;

export function starterRequest(
  draft:
    | { kind: "task"; title: string; tomorrow: boolean }
    | { kind: "habit"; name: string; time: string },
  timezone: string,
) {
  if (draft.kind === "habit")
    return {
      path: "/habits",
      body: {
        name: draft.name.trim(),
        schedule: { time: draft.time, weekdays: [1, 2, 3, 4, 5, 6, 7] },
      },
    };
  return {
    path: "/tasks",
    body: {
      title: draft.title.trim(),
      plannedDay: shiftCalendarDay(
        calendarDay(new Date(), timezone),
        draft.tomorrow ? 1 : 0,
      ),
      projectId: null,
      priority: "NORMAL",
    },
  };
}

export function calendarWeek(day: string) {
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  const mondayOffset = (weekday + 6) % 7;
  return Array.from({ length: 7 }, (_, index) =>
    shiftCalendarDay(day, index - mondayOffset),
  );
}

export function calendarInstant(localTime: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localTime)) return null;
  const wall = Date.parse(localTime + "Z");
  if (!Number.isFinite(wall)) return null;

  // Sample both sides of a clock transition, then keep only exact wall-time matches.
  const halfDay = 12 * 60 * 60 * 1000;
  const candidates = [-2, -1, 0, 1, 2].map((step) => {
    const sample = wall + step * halfDay;
    const sampleWall = Date.parse(
      calendarDateTime(new Date(sample), timeZone) + "Z",
    );
    return wall - (sampleWall - sample);
  });
  const matches = candidates
    .filter(
      (instant) => calendarDateTime(new Date(instant), timeZone) === localTime,
    )
    .sort((left, right) => left - right);
  return matches.length ? new Date(matches[0]).toISOString() : null;
}

export function blockKey(
  block: Pick<CalendarEventRecord, "id" | "recurrence">,
) {
  return block.recurrence ? block.id + "." + block.recurrence.day : block.id;
}

export function monthAt(day: string, offset = 0) {
  const value = new Date(day.slice(0, 7) + "-01T00:00:00Z");
  value.setUTCMonth(value.getUTCMonth() + offset);
  return value.toISOString().slice(0, 10);
}

export async function calendarOverlaps(
  startsAt: string,
  endsAt: string,
  timezone: string,
  edited: CalendarEventRecord | undefined,
  read: (query: string) => Promise<CalendarDayRecord | CalendarRangeRecord>,
) {
  const startDay = calendarDay(new Date(startsAt), timezone);
  const endDay = calendarDay(new Date(Date.parse(endsAt) - 1), timezone);
  const editedKey = edited && blockKey(edited);
  const conflicts = new Map<string, string>();
  const lastMonth = monthAt(endDay);
  for (
    let month = monthAt(startDay);
    month <= lastMonth;
    month = monthAt(month, 1)
  ) {
    const schedule = await read(
      startDay === endDay ? "day=" + startDay : "monthOf=" + month,
    );
    for (const { items } of "days" in schedule ? schedule.days : [schedule]) {
      for (const block of items) {
        const key = blockKey(block);
        if (
          key !== editedKey &&
          block.startsAt < endsAt &&
          block.endsAt > startsAt
        ) {
          conflicts.set(key, block.title);
        }
      }
    }
    if (conflicts.size || month === lastMonth) break;
  }
  return conflicts;
}

export function monthCells(day: string) {
  const start = monthAt(day);
  const date = new Date(start + "T00:00:00Z");
  const firstColumn = (date.getUTCDay() + 6) % 7;
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  const length = date.getUTCDate();
  return Array.from(
    { length: Math.ceil((firstColumn + length) / 7) * 7 },
    (_, index) => {
      const dayIndex = index - firstColumn;
      return dayIndex >= 0 && dayIndex < length
        ? shiftCalendarDay(start, dayIndex)
        : null;
    },
  );
}

export const calendarSources = { WORK: "Work", PERSONAL: "Personal" } as const;
export const calendarKinds = {
  BLOCK: "Time block",
  MEETING: "Meeting",
  APPOINTMENT: "Appointment",
} as const;

export function todayTasks(today: TodayRecord) {
  const planOrder = new Map(
    (today.plan?.approvedAt ? today.plan.items : []).map(
      ({ taskId }, index) => [taskId, index],
    ),
  );
  const all = [
    ...new Map(
      [...today.dueTasks, ...(today.plannedTasks ?? [])].map((task) => [
        task.id,
        task,
      ]),
    ).values(),
  ];
  const priorities = all
    .filter((task) => planOrder.has(task.id) || task.priority === "HIGH")
    .sort(
      (a, b) =>
        (planOrder.get(a.id) ?? Infinity) - (planOrder.get(b.id) ?? Infinity),
    )
    .slice(0, 3);
  return {
    priorities,
    anytime: all.filter(({ id }) => !priorities.some((task) => task.id === id)),
  };
}

export function availableSlot(
  day: string,
  timezone: string,
  task: Pick<TaskRecord, "estimatedMinutes">,
  blocks: CalendarEventRecord[],
  now = Date.now(),
) {
  const from = calendarInstant(day + "T08:00", timezone);
  const to = calendarInstant(day + "T22:00", timezone);
  if (!from || !to) return null;
  const duration = (task.estimatedMinutes ?? 30) * 60_000;
  const quarterHour = 15 * 60_000;
  let candidate = Math.max(
    Date.parse(from),
    Math.ceil(now / quarterHour) * quarterHour,
  );
  for (const block of [...blocks].sort((left, right) =>
    left.startsAt.localeCompare(right.startsAt),
  )) {
    const startsAt = Date.parse(block.startsAt);
    const endsAt = Date.parse(block.endsAt);
    if (endsAt <= candidate) continue;
    if (startsAt >= candidate + duration) break;
    candidate = endsAt;
  }
  return candidate + duration <= Date.parse(to)
    ? {
        startsAt: new Date(candidate).toISOString(),
        endsAt: new Date(candidate + duration).toISOString(),
      }
    : null;
}

export function timeline(
  blocks: CalendarEventRecord[],
  day: string,
  timezone: string,
) {
  const dayMinutes = 24 * 60;
  const minute = (iso: string) => {
    const local = calendarDateTime(new Date(iso), timezone);
    if (local.slice(0, 10) < day) return 0;
    if (local.slice(0, 10) > day) return dayMinutes;
    return Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
  };
  const events = blocks
    .map((block) => {
      const start = minute(block.startsAt);
      // Keep events readable when a fall-back transition repeats the displayed hour.
      const elapsed =
        (Date.parse(block.endsAt) - Date.parse(block.startsAt)) / 60_000;
      const localEnd = minute(block.endsAt);
      const end =
        localEnd > start
          ? localEnd
          : Math.min(start + Math.max(elapsed, 1), dayMinutes);
      return { block, start, end, lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
  let group: typeof events = [];
  let laneEnds: number[] = [];
  let groupEnd = 0;
  const finishGroup = () => {
    for (const event of group) event.lanes = laneEnds.length;
    group = [];
    laneEnds = [];
  };
  for (const event of events) {
    if (event.start >= groupEnd) {
      finishGroup();
      groupEnd = 0;
    }
    const free = laneEnds.findIndex((end) => end <= event.start);
    event.lane = free === -1 ? laneEnds.length : free;
    laneEnds[event.lane] = event.end;
    groupEnd = Math.max(groupEnd, event.end);
    group.push(event);
  }
  finishGroup();
  return events;
}
