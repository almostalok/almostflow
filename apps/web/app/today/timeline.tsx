"use client";
import type {
  TaskRecord,
  CalendarDayRecord,
} from "@almostflow/contracts/execution";
import {
  calendarDateTime,
  calendarWeek,
  blockKey,
} from "@almostflow/contracts/planner";
import { useState, type MouseEventHandler, type ReactNode } from "react";
import { inSchedule, useTimetable } from "../habits/timetable";
import { CardScroll } from "../card-scroll";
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
  task?: TaskRecord;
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
  focusCard,
  tasks,
  onComplete,
  onPick,
  onChecked,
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
  focusCard: ReactNode;
  tasks: TaskRecord[];
  onComplete: (task: TaskRecord) => void;
  onPick: (id: string) => void;
  onChecked: () => void;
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
          onChange={(e) =>
            void state.check(h, day, e.target.checked).then((ok) => {
              if (ok) onChecked();
            })
          }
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
      task: tasks.find((t) => t.id === event.taskId),
      complete:
        !!event.completed ||
        tasks.some((t) => t.id === event.taskId && t.status === "COMPLETED"),
    });
  }
  const done = items.filter((h) => h.checkedDays.includes(day)).length;
  rows.sort((a, b) => a.time.localeCompare(b.time));
  const past = rows.filter((r) => r.complete),
    upcoming = rows.filter((r) => !r.complete);
  const trace = (r: Row) => {
    const live = day === today && r.time <= clock && r.end && r.end > clock;
    return (
      <li
        key={r.key}
        className="paperEvent"
        data-active={!!live}
        data-kind={r.kind}
      >
        <div>
          {r.check}
          {r.task && !r.complete && day === today && (
            <input
              aria-label={"Complete " + r.task.title}
              type="checkbox"
              onChange={() => onComplete(r.task!)}
            />
          )}
          <button onClick={r.check ? onOpenHabits : onOpenCalendar}>
            {r.name}
          </button>
          <small>
            {r.kind === "habit"
              ? "Routine"
              : r.kind === "MEETING"
                ? "Meeting"
                : r.kind === "APPOINTMENT"
                  ? "Appointment"
                  : r.task
                    ? "Task"
                    : "Time block"}
          </small>
        </div>
        <footer>
          <time>{r.time}</time>
          {r.end && <span>– {r.end}</span>}
          {live && <b>Now</b>}
          {r.task && !r.complete && day === today && (
            <button
              onClick={() => {
                onPick(r.task!.id);
                document
                  .querySelector('[aria-label="Focus mode"]')
                  ?.scrollIntoView({ block: "center" });
              }}
            >
              Focus on task ↗
            </button>
          )}
        </footer>
      </li>
    );
  };
  const select = (key: string) => {
    onSelect(key);
    showMonth(false);
  };
  return (
    <section aria-label="Calendar">
      <section aria-label="Habits">
        {past.length > 0 && (
          <details className="history">
            <summary>
              {done} of {items.length} routines complete
              {past.length > done &&
                ` · ${past.length - done} other activities done`}
            </summary>
            <CardScroll kind="quick" label="completed activities">
              <ol>{past.map(trace)}</ol>
            </CardScroll>
          </details>
        )}
        {state.error && (
          <p role="alert">
            {state.error} <button onClick={state.reload}>Retry</button>
          </p>
        )}
        {!state.data && !state.error && <p role="status">Loading routines…</p>}
        <CardScroll
          kind="agenda"
          label="schedule cards"
          key={day}
          anchor={!!state.data && !!events && day === today}
        >
          <ol className="schedule">
            {upcoming
              .filter((r) => day === today && r.time <= clock)
              .map(trace)}
            {focusCard && (
              <li className="focusPaper">
                {focusCard}
                <svg className="plane" aria-hidden="true" viewBox="0 0 60 50">
                  <path
                    fill="white"
                    stroke="#aa9585"
                    d="M2 3L57 13 30 44 25 29Z"
                  />
                  <path
                    fill="#dbd0c8"
                    stroke="#948675"
                    d="M2 3L34 24 30 44 25 29Z"
                  />
                  <path fill="#f7f4f0" d="M5 6L40 24 31 41 34 23Z" />
                </svg>
              </li>
            )}
            {upcoming.filter((r) => day !== today || r.time > clock).map(trace)}
          </ol>
        </CardScroll>
        {state.data && events && !rows.length && (
          <p className="emptySchedule">
            No scheduled blocks. Add a routine or book time below.
          </p>
        )}
        <div className="scheduleTools">
          <button onClick={onOpenHabits} aria-label="Expand Habits">
            <Icon name="habit" size={17} /> Habits
          </button>
          <button onClick={onOpenCalendar} aria-label="Expand Calendar">
            <Icon name="calendar" size={17} /> Calendar
          </button>
        </div>
      </section>
      <div className="dates">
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
      </div>
    </section>
  );
}
