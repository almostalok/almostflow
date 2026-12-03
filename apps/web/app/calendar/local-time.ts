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
