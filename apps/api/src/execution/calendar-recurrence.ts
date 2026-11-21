const DAY = 86_400_000;
const HOUR = 3_600_000;
const LAST_SUPPORTED_DAY = Date.parse("9999-12-31T00:00:00.000Z") / DAY;

export type RecurrenceSeries = {
  startsAt: string;
  endsAt: string;
  frequency: "DAILY" | "WEEKLY";
  timezone: string;
  until: string | null;
};

export type RecurrenceOccurrence = {
  day: string;
  startsAt: string;
  endsAt: string;
};

function formatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    era: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
    hourCycle: "h23",
  });
}

// Use UTC fields as a neutral representation of a civil clock reading.
function clockReading(instant: number, zone: Intl.DateTimeFormat): number {
  const parts = Object.fromEntries(
    zone.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  const year = Number(parts.year);
  const date = new Date(0);
  date.setUTCFullYear(
    parts.era === "BC" ? 1 - year : year,
    Number(parts.month) - 1,
    Number(parts.day),
  );
  date.setUTCHours(
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
    Number(parts.fractionalSecond),
  );
  return date.valueOf();
}

function dayString(day: number): string {
  return new Date(day * DAY).toISOString().split("T")[0];
}

function dayNumber(day: string): number {
  const instant = Date.parse(day + "T00:00:00.000Z");
  const value = instant / DAY;
  return Number.isFinite(value) && dayString(value) === day ? value : NaN;
}

export function seriesLocalDay(value: Date, timezone: string): string {
  return dayString(
    Math.floor(clockReading(value.valueOf(), formatter(timezone)) / DAY),
  );
}

export function calendarDayWindows(
  day: string,
  timezone: string,
): { fromAt: Date; toAt: Date }[] {
  const midnight = dayNumber(day) * DAY;
  if (!Number.isFinite(midnight)) return [];

  const zone = formatter(timezone);
  const offsetAt = (instant: number) => clockReading(instant, zone) - instant;
  const limit = midnight + DAY + 36 * HOUR;
  let segmentStart = midnight - 36 * HOUR;
  let offset = offsetAt(segmentStart);
  const windows: { fromAt: Date; toAt: Date }[] = [];

  function appendIntersection(segmentEnd: number) {
    const from = Math.max(segmentStart, midnight - offset);
    const to = Math.min(segmentEnd, midnight + DAY - offset);
    if (from >= to) return;
    const previous = windows.at(-1);
    if (previous?.toAt.valueOf() === from) previous.toAt = new Date(to);
    else windows.push({ fromAt: new Date(from), toAt: new Date(to) });
  }

  let probe = segmentStart;
  while (probe < limit) {
    const next = Math.min(probe + 6 * HOUR, limit);
    const nextOffset = offsetAt(next);
    if (nextOffset === offset) {
      probe = next;
      continue;
    }
    let low = probe;
    let high = next;
    while (high - low > 1) {
      const middle = low + Math.floor((high - low) / 2);
      if (offsetAt(middle) === offset) low = middle;
      else high = middle;
    }
    appendIntersection(high);
    segmentStart = high;
    offset = offsetAt(high);
    probe = high;
  }
  appendIntersection(limit);
  return windows;
}

function resolveClockReading(wall: number, zone: Intl.DateTimeFormat): number {
  const offsets = new Set<number>();
  // Sample both sides of the candidate UTC range to pick up any changed offset.
  for (const probe of [wall - 36 * HOUR, wall, wall + 36 * HOUR]) {
    offsets.add(clockReading(probe, zone) - probe);
  }
  let earliest = Infinity;
  for (const offset of offsets) {
    const candidate = wall - offset;
    if (clockReading(candidate, zone) === wall)
      earliest = Math.min(earliest, candidate);
  }
  return earliest;
}

function prepare(series: RecurrenceSeries) {
  const zone = formatter(series.timezone);
  const startsAt = Date.parse(series.startsAt);
  const duration = Date.parse(series.endsAt) - startsAt;
  const wall = clockReading(startsAt, zone);
  const anchorDay = Math.floor(wall / DAY);
  const wallTime = wall - anchorDay * DAY;
  const step = series.frequency === "DAILY" ? 1 : 7;
  const lastDay =
    series.until === null ? LAST_SUPPORTED_DAY : dayNumber(series.until);
  return { zone, startsAt, duration, anchorDay, wallTime, step, lastDay };
}

function startOnDay(series: ReturnType<typeof prepare>, day: number) {
  return day === series.anchorDay
    ? series.startsAt
    : resolveClockReading(day * DAY + series.wallTime, series.zone);
}

function occurrence(
  day: number,
  startsAt: number,
  duration: number,
): RecurrenceOccurrence {
  return {
    day: dayString(day),
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(startsAt + duration).toISOString(),
  };
}

export function recurrenceOccurrence(
  series: RecurrenceSeries,
  originalDay: string,
): RecurrenceOccurrence | null {
  const prepared = prepare(series);
  const day = dayNumber(originalDay);
  const distance = day - prepared.anchorDay;
  if (distance < 0 || day > prepared.lastDay || distance % prepared.step !== 0)
    return null;

  const startsAt = startOnDay(prepared, day);
  return Number.isFinite(startsAt)
    ? occurrence(day, startsAt, prepared.duration)
    : null;
}

export function recurrenceOccurrences(
  series: RecurrenceSeries,
  from: Date,
  to: Date,
): RecurrenceOccurrence[] {
  const lower = from.valueOf();
  const upper = to.valueOf();
  if (!(lower < upper)) return [];
  const prepared = prepare(series);

  // A matching start can precede the window by its duration. Pad the UTC dates
  // by a day in either direction to account for the series zone's UTC offset.
  const firstCandidate = Math.floor((lower - prepared.duration - DAY) / DAY);
  const lastCandidate = Math.floor((upper + DAY) / DAY);
  const distance = Math.max(0, firstCandidate - prepared.anchorDay);
  const firstDay =
    prepared.anchorDay + Math.ceil(distance / prepared.step) * prepared.step;
  const lastDay = Math.min(lastCandidate, prepared.lastDay);

  const matching: { day: number; startsAt: number }[] = [];
  for (let day = firstDay; day <= lastDay; day += prepared.step) {
    const startsAt = startOnDay(prepared, day);
    if (startsAt < upper && startsAt + prepared.duration > lower) {
      matching.push({ day, startsAt });
    }
  }
  return matching
    .sort((a, b) => a.startsAt - b.startsAt)
    .map(({ day, startsAt }) => occurrence(day, startsAt, prepared.duration));
}
