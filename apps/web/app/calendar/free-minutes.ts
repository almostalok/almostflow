import { calendarInstant } from "@almostflow/contracts/planner";
import type { CalendarDayRecord } from "@almostflow/contracts/execution";
export function freeMinutes(
  day: string,
  timezone: string,
  items: CalendarDayRecord["items"],
) {
  const start = Date.parse(calendarInstant(day + "T09:00", timezone) ?? "");
  const end = Date.parse(calendarInstant(day + "T18:00", timezone) ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  const blocks = items
    .map(
      (event) =>
        [Date.parse(event.startsAt), Date.parse(event.endsAt)] as const,
    )
    .sort((a, b) => a[0] - b[0]);
  let position = start;
  let free = 0;
  for (const [from, to] of blocks) {
    if (from >= end || to <= position) continue;
    free += Math.max(0, from - position);
    position = Math.min(end, to);
  }
  return Math.floor((free + end - position) / 60_000);
}
