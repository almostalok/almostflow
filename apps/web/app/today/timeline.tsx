"use client";
import type { CalendarDayRecord } from "@almostflow/contracts/execution";
import {
  calendarDateTime,
  calendarWeek,
  blockKey,
} from "@almostflow/contracts/planner";
import { useState, type MouseEventHandler, type ReactNode } from "react";
import { inSchedule, useTimetable } from "../habits/timetable";
import { Icon } from "../ui-icon";
import s from "./day.module.css";
const longMonth = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const weekday = ["M", "T", "W", "T", "F", "S", "S"];
type Row = {
  key: string;
  name: string;
  time: string;
  end?: string;
  kind: string;
  complete: boolean;
  check?: ReactNode;
};
export function Timeline({
  owner,
  day,
  today,
  timezone,
  clock,
  events,
  revision,
  onSelect,
  onOpenHabits,
  onOpenCalendar,
  children,
  monthData,
}: {
  owner: string;
  day: string;
  today: string;
  timezone: string;
  clock: string;
  events?: CalendarDayRecord["items"];
  revision: number;
  onSelect: (day: string) => void;
  onOpenHabits: MouseEventHandler<HTMLButtonElement>;
  onOpenCalendar: MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
  monthData: CalendarDayRecord[];
}) {
  const [fullMonth, showMonth] = useState(false);
  const week = calendarWeek(day);
  const state = useTimetable(owner, week[0], week[6], revision);
  const items =
    state.data?.items.filter((h) => h.time && inSchedule(h, day)) ?? [];
  const rows: Row[] = items.map((h) => {
    const complete = h.checkedDays.includes(day);
    return {
      key: h.id,
      name: h.name,
      time: h.time!,
      kind: "habit",
      complete,
      check: (
        <input
          type="checkbox"
          aria-label={"Complete " + h.name}
          disabled={state.pending(h, day) || day > today}
          checked={complete}
          onChange={(e) => void state.check(h, day, e.target.checked)}
        />
      ),
    };
  });
  for (const event of events ?? []) {
    const start = calendarDateTime(new Date(event.startsAt), timezone),
      end = calendarDateTime(new Date(event.endsAt), timezone);
    rows.push({
      key: blockKey(event),
      name: event.title,
      time: start.slice(0, 10) < day ? "00:00" : start.slice(11),
      end: end.slice(0, 10) > day ? "24:00" : end.slice(11),
      kind: event.kind,
      complete: !!event.completed,
    });
  }
  const done = items.filter((h) => h.checkedDays.includes(day)).length;
  rows.sort((a, b) => a.time.localeCompare(b.time));
  const split = rows.findIndex((row) => row.time > clock);
  const trace = (row: Row) => (
    <li
      key={row.key}
      className={s.stop}
      data-type={row.kind}
      data-done={row.complete}
    >
      <time>{row.time}</time>
      <i aria-hidden="true" />
      {row.check ? (
        <label>
          <span>{row.name}</span>
          {row.check}
        </label>
      ) : (
        <button type="button" onClick={onOpenCalendar}>
          <span>{row.name}</span>
          <small>
            {row.kind === "MEETING"
              ? "Meeting"
              : row.kind === "APPOINTMENT"
                ? "Appointment"
                : "Time block"}{" "}
            · until {row.end}
          </small>
        </button>
      )}
    </li>
  );
  const select = (key: string) => {
    onSelect(key);
    showMonth(false);
  };
  const marker =
    day === today && clock && rows.length > 0 ? (
      <li className={s.now}>
        <time>{clock}</time>
        <i />
        <span />
      </li>
    ) : null;
  return (
    <section aria-label="Calendar" className={s.panel + " " + s.timeline}>
      <header>
        <h2>Schedule</h2>
        <button
          aria-label="Expand Calendar"
          className={s.icon}
          onClick={onOpenCalendar}
        >
          <Icon name="expand" size={17} />
        </button>
      </header>
      <div className={s.monthLine}>
        <button
          onClick={() => showMonth(!fullMonth)}
          aria-expanded={fullMonth}
          aria-label={
            longMonth.format(new Date(day + "T00:00:00Z")) +
            (fullMonth ? ", Show week" : ", Show month")
          }
        >
          {longMonth.format(new Date(day + "T00:00:00Z"))}
          <Icon name="down" size={15} />
        </button>
        {day !== today && (
          <button type="button" onClick={() => select(today)}>
            Today
          </button>
        )}
      </div>
      {fullMonth ? (
        children
      ) : (
        <div className={s.week}>
          {week.map((d, i) => {
            const num = Number(d.slice(-2));
            return (
              <button
                key={d}
                title={new Date(d + "T00:00:00Z").toLocaleDateString("en", {
                  dateStyle: "full",
                  timeZone: "UTC",
                })}
                aria-current={d === today ? "date" : undefined}
                aria-pressed={day === d}
                onClick={() => select(d)}
              >
                <span>{weekday[i]}</span>
                <strong>{num}</strong>
                <span className={s.sr}>
                  {" "}
                  {longMonth.format(new Date(d + "T00:00:00Z"))}
                </span>
                {monthData.find((e) => e.day === d)?.items.length ? (
                  <i />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
      <section className={s.routines} aria-label="Habits">
        <div className={s.summary}>
          <Icon name="habit" size={16} />
          <strong>Habits</strong>
          <span>
            {done} of {items.length} done
          </span>
          <button
            onClick={onOpenHabits}
            aria-label="Expand Habits"
            className={s.icon}
          >
            <Icon name="expand" size={15} />
          </button>
        </div>
        {state.error && (
          <p role="alert">
            {state.error} <button onClick={state.reload}>Retry</button>
          </p>
        )}
        {!state.data && !state.error && <p role="status">Loading routines…</p>}
        {rows.length ? (
          <ol className={s.line}>
            {rows.slice(0, split === -1 ? rows.length : split).map(trace)}
            {marker}
            {split !== -1 && rows.slice(split).map(trace)}
          </ol>
        ) : (
          state.data &&
          events && (
            <div className={s.blank}>
              No blocks scheduled. Add your regular routine or reserve time for
              a meeting.
            </div>
          )
        )}
        {!items.length && state.data && (
          <button className={s.subtle} type="button" onClick={onOpenHabits}>
            <Icon name="add" size={16} />
            Set up a routine
          </button>
        )}
      </section>
    </section>
  );
}
