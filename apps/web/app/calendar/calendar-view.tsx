"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CalendarDayRecord,
  CalendarEventRecord as Block,
  CalendarRangeRecord,
  TaskRecord,
} from "@almostflow/contracts/execution";
import {
  blockKey,
  calendarDateTime,
  calendarDay,
  calendarKinds,
  calendarSources,
  monthAt,
  shiftCalendarDay,
  timeline,
} from "@almostflow/contracts/planner";
import { PlannerDialog } from "../planner-dialog";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import { CalendarEditor, taskOptions } from "./calendar-editor";
import { MonthPicker } from "./month-picker";
import styles from "../planner.module.css";
import calendar from "./calendar.module.css";

type Mode = "Day" | "Week" | "Schedule";
type Editor = { start: string; block?: Block };
const hours = Array.from({ length: 24 }, (_, hour) =>
  String(hour).padStart(2, "0"),
);
const modes: Mode[] = ["Day", "Week", "Schedule"];
const date = (day: string) => new Date(day + "T00:00:00Z");
const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const shortLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  timeZone: "UTC",
});
const rangeLabel = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function BlockTime({
  block,
  timezone,
}: {
  block: Block;
  timezone: string;
}) {
  const from = calendarDateTime(new Date(block.startsAt), timezone);
  const to = calendarDateTime(new Date(block.endsAt), timezone);
  const nextDay = to.slice(0, 10) !== from.slice(0, 10);
  return (
    <>
      <time dateTime={block.startsAt}>{from.slice(11)}</time>
      {"–"}
      <time dateTime={block.endsAt}>
        {nextDay ? dayLabel.format(date(to.slice(0, 10))) + " " : ""}
        {to.slice(11)}
      </time>
    </>
  );
}

function ScrollGrid({
  days,
  selected,
  today,
  timezone,
  onOpen,
  onAdd,
  onSelectDay,
}: {
  days: CalendarDayRecord[];
  selected: string;
  today: string;
  timezone: string;
  onOpen: (day: string, block: Block) => void;
  onAdd: (day: string, time: string) => void;
  onSelectDay?: (day: string) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now);
  const columns = days.map(({ day }) => day).join("|");
  const localNow = calendarDateTime(new Date(now), timezone);
  const currentMinute =
    Number(localNow.slice(11, 13)) * 60 + Number(localNow.slice(14));
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!columns) return;
    const clock = calendarDateTime(new Date(), timezone);
    const hour = columns.includes(clock.slice(0, 10))
      ? Number(clock.slice(11, 13))
      : 8;
    viewport.current?.scrollTo({ top: Math.max(0, hour - 1) * 48 });
  }, [columns, timezone]);
  useEffect(() => {
    const el = viewport.current;
    const selectedCell = el?.querySelector<HTMLElement>(
      '[data-day="' + selected + '"]',
    );
    if (!el || !selectedCell) return;
    const align = () => {
      el.scrollLeft = Math.max(0, selectedCell.offsetLeft - 60);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    return () => observer.disconnect();
  }, [columns, selected]);
  return (
    <div
      className={calendar.viewport}
      ref={viewport}
      aria-label="Hourly calendar"
    >
      <div className={calendar.hourGrid} data-single={days.length === 1}>
        <div className={calendar.hours} aria-hidden="true">
          <div className={calendar.gridHeading} />
          {hours.map((hour) => (
            <span key={hour}>{hour}:00</span>
          ))}
        </div>
        {days.map(({ day, items }) => (
          <section
            className={calendar.column}
            key={day}
            data-day={day}
            data-selected={selected === day}
            aria-label={dayLabel.format(date(day))}
          >
            <header className={calendar.gridHeading}>
              {onSelectDay ? (
                <button
                  type="button"
                  aria-label={shortLabel.format(date(day)) + ", open day view"}
                  aria-current={day === today ? "date" : undefined}
                  onClick={() => onSelectDay(day)}
                >
                  {shortLabel.format(date(day))}
                </button>
              ) : (
                shortLabel.format(date(day))
              )}
            </header>
            <div className={calendar.gridDay}>
              {hours.map((hour) => (
                <div key={hour} className={calendar.slots} aria-hidden="true">
                  {["00", "30"].map((minute) => (
                    <button
                      key={minute}
                      tabIndex={-1}
                      type="button"
                      aria-label={
                        "Add block " + day + " " + hour + ":" + minute
                      }
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onAdd(day, hour + ":" + minute)}
                    />
                  ))}
                </div>
              ))}
              {day === today && (
                <div
                  aria-hidden="true"
                  className={calendar.now}
                  style={{ top: (currentMinute / 1440) * 100 + "%" }}
                />
              )}
              {timeline(items, day, timezone).map(
                ({ block, start, end, lane, lanes }) => (
                  <button
                    type="button"
                    className={calendar.event}
                    data-kind={block.kind}
                    data-compact={end - start < 55}
                    key={blockKey(block)}
                    style={{
                      top: (start / 1440) * 100 + "%",
                      height: ((end - start) / 1440) * 100 + "%",
                      left: (lane / lanes) * 100 + "%",
                      width: 100 / lanes + "%",
                    }}
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      onOpen(day, block);
                    }}
                  >
                    <strong>{block.title}</strong>
                    <small>
                      <BlockTime block={block} timezone={timezone} />
                    </small>
                    <span className={styles.visuallyHidden}>
                      {calendarKinds[block.kind]}
                    </span>
                  </button>
                ),
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export function CalendarView({
  owner,
  timezone,
  initialDay,
  onChanged,
}: {
  owner: string;
  timezone: string;
  initialDay: string;
  onChanged?: () => void;
}) {
  const today = calendarDay(new Date(), timezone);
  const [selected, setSelected] = useState(initialDay);
  const [mode, setMode] = useState<Mode>("Week");
  const [month, setMonth] = useState(monthAt(initialDay));
  const [sources, setSources] = useState({ WORK: true, PERSONAL: true });
  const [week, setWeek] = useState<CalendarRangeRecord>();
  const [monthRange, setMonthRange] = useState<CalendarRangeRecord>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  const [monthError, setMonthError] = useState(false);
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [tasks, setTasks] = useState<Pick<TaskRecord, "id" | "title">[]>();
  const [editorError, setEditorError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(false);
    void plannerRequest<CalendarRangeRecord>(
      owner,
      "/events?weekOf=" + selected,
      { signal },
    )
      .then((range) => {
        if (!signal.aborted) setWeek(range);
      })
      .catch(() => {
        if (!signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [owner, selected, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    setMonthError(false);
    void plannerRequest<CalendarRangeRecord>(
      owner,
      "/events?monthOf=" + month,
      { signal: controller.signal },
    )
      .then((range) => {
        if (!controller.signal.aborted) setMonthRange(range);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMonthError(true);
      });
    return () => controller.abort();
  }, [owner, month, attempt]);
  useEffect(() => {
    if (!editor || tasks) return;
    const controller = new AbortController();
    void taskOptions(owner, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setTasks(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEditorError(true);
      });
    return () => controller.abort();
  }, [owner, editor, tasks]);

  const ready = week?.days.some((item) => item.day === selected);
  const days = ready
    ? week!.days.map((day) => ({
        ...day,
        items: day.items.filter((block) => sources[block.source] ?? true),
      }))
    : [];
  const selectedVisible =
    mode === "Day" ? days.filter(({ day }) => day === selected) : days;
  function select(day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < "0001-01-01") return;
    setSelected(day);
    setMonth(monthAt(day));
    setNotice("");
  }
  function open(day: string, time: string, block?: Block) {
    setEditorError(false);
    setEditor({ start: day + "T" + time, block });
  }

  return (
    <>
      <div className={calendar.toolbar}>
        <div className={styles.segmented} aria-label="Calendar view">
          {modes.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <div className={styles.inline}>
          <button
            className={styles.iconButton}
            type="button"
            aria-label={"Previous " + (mode === "Day" ? "day" : "week")}
            onClick={() =>
              select(shiftCalendarDay(selected, mode === "Day" ? -1 : -7))
            }
          >
            <Icon name="previous" size={18} />
          </button>
          <strong>
            {mode === "Day"
              ? dayLabel.format(date(selected))
              : days.length
                ? rangeLabel.formatRange(
                    date(days[0].day),
                    date(days.at(-1)!.day),
                  )
                : "Week of " + dayLabel.format(date(selected))}
          </strong>
          <button
            className={styles.iconButton}
            type="button"
            aria-label={"Next " + (mode === "Day" ? "day" : "week")}
            onClick={() =>
              select(shiftCalendarDay(selected, mode === "Day" ? 1 : 7))
            }
          >
            <Icon name="next" size={18} />
          </button>
        </div>
        <div className={styles.inline}>
          <span className={styles.muted}>{timezone}</span>
          <button
            type="button"
            className={styles.quiet}
            onClick={() => select(today)}
          >
            Today
          </button>
          <button
            type="button"
            className={styles.primary}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              open(selected, "09:00");
            }}
          >
            Add block
          </button>
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className={calendar.workspace}>
        <aside className={styles.card}>
          <MonthPicker
            month={month}
            today={today}
            selected={selected}
            days={
              monthRange?.startDay === month
                ? monthRange.days.map((day) => ({
                    ...day,
                    items: day.items.filter(
                      (block) => sources[block.source] ?? true,
                    ),
                  }))
                : []
            }
            onChangeMonth={setMonth}
            onSelect={select}
          />
          {monthError && (
            <button
              type="button"
              className={styles.quiet}
              onClick={() => setAttempt(attempt + 1)}
            >
              Retry month markers
            </button>
          )}
          <fieldset className={styles.sources}>
            <legend>Calendar sources</legend>
            {Object.entries(calendarSources).map(([key, label]) => {
              const source = key as keyof typeof calendarSources;
              return (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={sources[source]}
                    onChange={(event) =>
                      setSources({ ...sources, [source]: event.target.checked })
                    }
                  />
                  {label}
                </label>
              );
            })}
          </fieldset>
        </aside>
        <div className={calendar.detail}>
          {days.length > 0 && (
            <nav className={calendar.strip} aria-label="Days of the week">
              {days.map(({ day }) => (
                <button
                  type="button"
                  key={day}
                  aria-pressed={selected === day}
                  aria-current={day === today ? "date" : undefined}
                  onClick={() => select(day)}
                >
                  {shortLabel.format(date(day))}
                </button>
              ))}
            </nav>
          )}
          {error ? (
            <p role="alert">
              Couldn’t load the calendar.{" "}
              <button
                type="button"
                className={styles.quiet}
                onClick={() => setAttempt(attempt + 1)}
              >
                Try again
              </button>
            </p>
          ) : !ready ? (
            <p role="status">Loading calendar…</p>
          ) : mode === "Schedule" ? (
            <div className={calendar.schedule}>
              {days
                .filter(({ items }) => items.length)
                .map(({ day, items }) => (
                  <section className={styles.card} key={day}>
                    <h3>{dayLabel.format(date(day))}</h3>
                    {items.map((block) => (
                      <button
                        type="button"
                        data-kind={block.kind}
                        key={blockKey(block)}
                        className={calendar.scheduleRow}
                        onClick={(event) => {
                          event.currentTarget.focus({ preventScroll: true });
                          open(day, "09:00", block);
                        }}
                      >
                        <span>
                          <BlockTime block={block} timezone={timezone} />
                        </span>
                        <strong>{block.title}</strong>
                        <span>{calendarKinds[block.kind]}</span>
                        <span>{calendarSources[block.source]}</span>
                      </button>
                    ))}
                  </section>
                ))}
              {!days.some(({ items }) => items.length) && (
                <p>No events for these calendar sources this week.</p>
              )}
            </div>
          ) : (
            <ScrollGrid
              days={selectedVisible}
              selected={selected}
              today={today}
              timezone={timezone}
              onOpen={(day, block) => open(day, "09:00", block)}
              onAdd={open}
              onSelectDay={
                mode === "Week"
                  ? (day) => {
                      select(day);
                      setMode("Day");
                    }
                  : undefined
              }
            />
          )}
        </div>
      </div>
      {editor && (
        <PlannerDialog
          title={editor.block ? editor.block.title : "New time block"}
          wide={false}
          onClose={() => setEditor(undefined)}
        >
          {editorError && (
            <p role="alert">
              Task choices couldn’t load. You can still edit this block.
            </p>
          )}
          {tasks || editorError ? (
            <div id="calendar-timezone">
              <p className={styles.muted}>Times in {timezone}</p>
              <CalendarEditor
                owner={owner}
                timezone={timezone}
                tasks={tasks ?? []}
                initialBlock={editor.block}
                initialStart={editor.start}
                onClose={() => setEditor(undefined)}
                onSaved={(message, savedDay) => {
                  if (savedDay) select(savedDay);
                  setNotice(message);
                  setEditor(undefined);
                  setAttempt(attempt + 1);
                  onChanged?.();
                }}
              />
            </div>
          ) : (
            <p role="status">Loading editor…</p>
          )}
        </PlannerDialog>
      )}
    </>
  );
}
