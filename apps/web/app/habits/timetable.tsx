"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEventHandler,
} from "react";
import type { HabitTimetable } from "@almostflow/contracts/execution";
import {
  calendarWeek,
  monthAt,
  monthCells,
  shiftCalendarDay,
} from "@almostflow/contracts/planner";
import { PlannerDialog } from "../planner-dialog";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import ui from "../planner.module.css";
import styles from "./timetable.module.css";

type Habit = HabitTimetable["items"][number];
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const date = (day: string) => new Date(day + "T00:00:00Z");
const label = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthLabel = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const inSchedule = (habit: Habit, day: string) =>
  habit.checkedDays.includes(day) ||
  (habit.createdDay <= day &&
    habit.weekdays.includes(date(day).getUTCDay() || 7));
const countDone = (items: Habit[], day: string) =>
  items.filter(({ checkedDays }) => checkedDays.includes(day)).length;

function useTimetable(
  owner: string,
  from: string,
  to: string,
  refresh: number,
) {
  const path = "/habits/timetable?" + new URLSearchParams({ from, to });
  const [loaded, setLoaded] = useState<{
    owner: string;
    path: string;
    data: HabitTimetable;
  }>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const saving = useRef(new Set<string>());
  const request = useRef<AbortController | null>(null);
  const current =
    loaded?.owner === owner && loaded.path === path ? loaded : undefined;

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setError("");
    void plannerRequest<HabitTimetable>(owner, path, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setLoaded({ owner, path, data });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Couldn’t load habits. Try again.");
      });
    return () => controller.abort();
  }, [owner, path, refresh, attempt]);

  async function check(habit: Habit, day: string, completed: boolean) {
    const key = habit.id + day;
    if (!current || saving.current.has(key)) return false;
    saving.current.add(key);
    setPending((value) => ({ ...value, [key]: completed }));
    setError("");
    try {
      await plannerRequest(
        owner,
        "/habits/" + habit.id + "/completions/" + day,
        { method: "PUT", body: { completed } },
      );
      request.current?.abort();
      setLoaded((value) =>
        value?.owner === owner
          ? {
              ...value,
              data: {
                ...value.data,
                items: value.data.items.map((item) => {
                  if (item.id !== habit.id) return item;
                  const checkedDays = item.checkedDays.filter(
                    (entry) => entry !== day,
                  );
                  if (completed) checkedDays.push(day);
                  return { ...item, checkedDays };
                }),
              },
            }
          : value,
      );
      setAttempt((value) => value + 1);
      return true;
    } catch {
      setError("Couldn’t save that check-off. Try again.");
      return false;
    } finally {
      saving.current.delete(key);
      setPending((value) => {
        const next = { ...value };
        delete next[key];
        return next;
      });
    }
  }
  const data = current && {
    ...current.data,
    items: current.data.items.map((habit) => ({
      ...habit,
      checkedDays: [
        ...habit.checkedDays.filter((day) => pending[habit.id + day] !== false),
        ...Object.keys(pending)
          .filter((key) => key.startsWith(habit.id) && pending[key])
          .map((key) => key.slice(habit.id.length))
          .filter((day) => !habit.checkedDays.includes(day)),
      ],
    })),
  };
  return {
    data,
    check,
    pending: (habit: Habit, day: string) => habit.id + day in pending,
    error,
    reload: () => setAttempt((value) => value + 1),
  };
}

export function HomeHabits({
  owner,
  day,
  revision,
  onOpen,
}: {
  owner: string;
  day: string;
  revision: number;
  onOpen: MouseEventHandler<HTMLButtonElement>;
}) {
  const state = useTimetable(owner, day, day, revision);
  const scheduled =
    state.data?.items.filter((habit) => habit.time && inSchedule(habit, day)) ??
    [];
  return (
    <>
      {state.error && (
        <p role="alert">
          {state.error}{" "}
          <button className={ui.quiet} type="button" onClick={state.reload}>
            Retry
          </button>
        </p>
      )}
      {state.data ? (
        scheduled.length ? (
          <>
            <p className={styles.dayProgress}>
              {countDone(scheduled, day)} of {scheduled.length} done
            </p>
            <ul className={styles.homeRows}>
              {scheduled.slice(0, 7).map((habit) => (
                <li key={habit.id}>
                  <time>{habit.time}</time>
                  <span>{habit.name}</span>
                  <input
                    type="checkbox"
                    aria-label={"Complete " + habit.name}
                    checked={habit.checkedDays.includes(day)}
                    disabled={
                      state.pending(habit, day) || day > state.data!.today
                    }
                    onChange={(event) =>
                      void state.check(habit, day, event.target.checked)
                    }
                  />
                </li>
              ))}
            </ul>
            {scheduled.length > 7 && (
              <button type="button" className={ui.quiet} onClick={onOpen}>
                Show all habits
              </button>
            )}
          </>
        ) : (
          <p className={ui.muted}>
            No habits scheduled for today.{" "}
            <button className={ui.quiet} type="button" onClick={onOpen}>
              Open timetable
            </button>
          </p>
        )
      ) : (
        !state.error && <p role="status">Loading habits…</p>
      )}
    </>
  );
}

function HabitsChart({
  days,
  items,
  selected,
  today,
  month,
  onSelect,
  showHistory,
}: {
  days: string[];
  items: Habit[];
  selected: string;
  today: string;
  month: boolean;
  onSelect: (day: string) => void;
  showHistory: () => void;
}) {
  const scheduled = items.filter((habit) => inSchedule(habit, selected));
  const total = scheduled.length;
  const done = countDone(scheduled, selected);
  const scale = Math.max(
    1,
    ...days.map(
      (day) => items.filter((habit) => inSchedule(habit, day)).length,
    ),
  );
  return (
    <aside className={styles.history}>
      <h3>{label.format(date(selected))}</h3>
      <p>
        {done} of {total} done
      </p>
      <progress
        max={Math.max(total, 1)}
        value={done}
        aria-label="Selected day completion"
      />
      <h4>Habit completions</h4>
      <div className={styles.chart}>
        <span className={styles.chartScale} aria-hidden="true">
          <span>{scale}</span>
          <span>{Math.floor(scale / 2)}</span>
          <span>0</span>
        </span>
        <div className={styles.bars} data-month={month}>
          {days.map((day, index) => {
            const count = countDone(items, day);
            const name = month ? day.slice(8) : weekdays[index][0];
            const visibleDay = !month || index % 5 === 0 ? name : "";
            return (
              <button
                key={day}
                type="button"
                onClick={() => onSelect(day)}
                aria-pressed={day === selected}
              >
                <span className={styles.barTrack}>
                  {day <= today && count > 0 && (
                    <span
                      className={styles.bar}
                      style={{ height: (count / scale) * 100 + "%" }}
                    >
                      {day === selected && <span>{count}</span>}
                    </span>
                  )}
                </span>
                <span className={styles.chartLabel}>{visibleDay}</span>
                <span className={ui.visuallyHidden}>
                  {" "}
                  {label.format(date(day))}
                  {day > today ? ", upcoming" : ", " + count + " completed"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {!month && (
        <button
          className={styles.historyLink}
          type="button"
          onClick={showHistory}
        >
          View habit history
        </button>
      )}
    </aside>
  );
}

export function HabitPlanner({
  owner,
  initialDay,
  onChanged,
}: {
  owner: string;
  initialDay: string;
  onChanged?: () => void;
}) {
  const [selected, setSelected] = useState(initialDay);
  const [month, setMonth] = useState(false);
  const [editor, setEditor] = useState<Habit | "new">();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const createId = useRef<string | null>(null);
  const timetable = useRef<HTMLDivElement>(null);
  const days = month
    ? monthCells(selected).filter((day): day is string => !!day)
    : calendarWeek(selected);
  const state = useTimetable(owner, days[0], days.at(-1)!, 0);
  const items = state.data?.items ?? [];
  const unscheduled = items.filter(({ time }) => time === null);
  const slots = [
    ...new Set(items.flatMap(({ time }) => (time ? [time] : []))),
  ].sort();
  const active = editor && editor !== "new" ? editor : undefined;
  const range = month
    ? monthLabel.format(date(selected))
    : label
        .formatRange(date(days[0]), date(days.at(-1)!))
        .replace(/^[A-Za-z]{3}, /, "");
  const schedule = (offset: number) =>
    setSelected(
      month
        ? monthAt(selected, offset)
        : shiftCalendarDay(selected, 7 * offset),
    );
  const loaded = Boolean(state.data);
  useEffect(() => {
    const viewport = timetable.current;
    const heading = viewport?.querySelector<HTMLElement>(
      'thead [data-selected="true"]',
    );
    const timeColumn = viewport?.querySelector<HTMLElement>("thead th");
    if (viewport && heading && timeColumn)
      viewport.scrollLeft = heading.offsetLeft - timeColumn.offsetWidth;
  }, [loaded, month, selected]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const weekdays = fields.getAll("weekday").map(Number);
    if (!weekdays.length) {
      setError("Select at least one weekday.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = { time: String(fields.get("time")), weekdays };
      if (active)
        await plannerRequest(owner, "/habits/" + active.id + "/schedule", {
          method: "PUT",
          body,
        });
      else {
        createId.current ??= crypto.randomUUID();
        await plannerRequest(owner, "/habits", {
          method: "POST",
          body: {
            id: createId.current,
            name: String(fields.get("name")).trim(),
            schedule: body,
          },
        });
      }
      setEditor(undefined);
      createId.current = null;
      state.reload();
      onChanged?.();
    } catch {
      setError("Couldn’t save that schedule. Try again.");
    } finally {
      setSaving(false);
    }
  }

  function toggle(habit: Habit, day: string, checked: boolean) {
    void state.check(habit, day, checked).then((saved) => {
      if (saved) onChanged?.();
    });
  }
  return (
    <div className={styles.planner}>
      <div className={styles.toolbar}>
        <div className={ui.segmented} role="group" aria-label="Habit period">
          <button
            type="button"
            aria-pressed={!month}
            onClick={() => setMonth(false)}
          >
            Week
          </button>
          <button
            type="button"
            aria-pressed={month}
            onClick={() => setMonth(true)}
          >
            Month
          </button>
        </div>
        <div className={styles.period}>
          <button
            type="button"
            className={ui.iconButton}
            aria-label="Previous period"
            onClick={() => schedule(-1)}
          >
            <Icon name="previous" size={18} />
          </button>
          <button
            type="button"
            className={ui.iconButton}
            aria-label="Next period"
            onClick={() => schedule(1)}
          >
            <Icon name="next" size={18} />
          </button>
          <strong>{range}</strong>
        </div>
        <button
          type="button"
          className={ui.primary + " " + styles.add}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            createId.current = null;
            setError("");
            setEditor("new");
          }}
        >
          <Icon name="add" size={20} /> Add habit
        </button>
      </div>
      {state.error && (
        <p role="alert">
          {state.error}{" "}
          <button type="button" className={ui.quiet} onClick={state.reload}>
            Retry
          </button>
        </p>
      )}
      {!state.data ? (
        !state.error && <p role="status">Loading timetable…</p>
      ) : (
        <div className={styles.workspace}>
          <div>
            {!month ? (
              <div
                className={styles.scroll}
                ref={timetable}
                tabIndex={0}
                role="region"
                aria-label="Weekly habit timetable"
              >
                <table className={styles.timetable}>
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      {days.map((day, index) => (
                        <th
                          key={day}
                          scope="col"
                          data-selected={day === selected}
                        >
                          <button
                            type="button"
                            aria-pressed={day === selected}
                            onClick={() => setSelected(day)}
                          >
                            {weekdays[index]} {Number(day.slice(8))}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {slots.map((time) => (
                      <tr key={time}>
                        <th scope="row">{time}</th>
                        {days.map((day) => (
                          <td key={day} data-selected={day === selected}>
                            {items
                              .filter(
                                (habit) =>
                                  habit.time === time && inSchedule(habit, day),
                              )
                              .map((habit) => (
                                <div className={styles.slot} key={habit.id}>
                                  <input
                                    type="checkbox"
                                    aria-label={
                                      "Complete " +
                                      habit.name +
                                      " " +
                                      label.format(date(day))
                                    }
                                    disabled={
                                      day > state.data!.today ||
                                      state.pending(habit, day)
                                    }
                                    checked={habit.checkedDays.includes(day)}
                                    onChange={(event) =>
                                      toggle(habit, day, event.target.checked)
                                    }
                                  />
                                  <button
                                    type="button"
                                    aria-label={
                                      "Edit " + habit.name + " schedule"
                                    }
                                    onClick={(event) => {
                                      event.currentTarget.focus({
                                        preventScroll: true,
                                      });
                                      setError("");
                                      setEditor(habit);
                                    }}
                                  >
                                    {habit.name}
                                  </button>
                                </div>
                              ))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!slots.length && (
                  <p className={styles.empty}>
                    Choose a time and days for your first habit.
                  </p>
                )}
              </div>
            ) : (
              <div
                className={styles.monthGrid}
                aria-label="Monthly habit history"
              >
                {weekdays.map((name) => (
                  <span key={name}>{name}</span>
                ))}
                {monthCells(selected).map((day, index) =>
                  day ? (
                    <button
                      type="button"
                      aria-pressed={day === selected}
                      onClick={() => setSelected(day)}
                      key={day}
                    >
                      <span>{Number(day.slice(8))}</span>
                      <small>
                        {day > state.data!.today
                          ? "Upcoming"
                          : countDone(items, day) + " done"}
                      </small>
                    </button>
                  ) : (
                    <span key={"empty-" + index} />
                  ),
                )}
              </div>
            )}
            {unscheduled.length > 0 && (
              <section
                className={styles.unscheduled}
                aria-label="Unscheduled habits"
              >
                <h3>Unscheduled</h3>
                {unscheduled.map((habit) => (
                  <div className={styles.slot} key={habit.id}>
                    <input
                      type="checkbox"
                      aria-label={"Complete " + habit.name}
                      checked={habit.checkedDays.includes(selected)}
                      disabled={
                        selected > state.data!.today ||
                        state.pending(habit, selected) ||
                        !inSchedule(habit, selected)
                      }
                      onChange={(event) =>
                        toggle(habit, selected, event.target.checked)
                      }
                    />
                    <span>{habit.name}</span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true });
                        setError("");
                        setEditor(habit);
                      }}
                    >
                      Set schedule
                    </button>
                  </div>
                ))}
              </section>
            )}
          </div>
          <HabitsChart
            days={days}
            items={items}
            selected={selected}
            month={month}
            today={state.data.today}
            onSelect={setSelected}
            showHistory={() => setMonth(true)}
          />
        </div>
      )}
      {editor && (
        <PlannerDialog
          title={active ? active.name : "Add habit"}
          wide={false}
          onClose={() => {
            if (!saving) setEditor(undefined);
          }}
        >
          <form
            className={styles.editor}
            onSubmit={(event) => void save(event)}
            onChange={() => {
              createId.current = null;
            }}
          >
            {!active && (
              <label>
                Name
                <input
                  className={ui.field}
                  type="text"
                  name="name"
                  required
                  maxLength={120}
                />
              </label>
            )}
            <label>
              Time
              <input
                className={ui.field}
                type="time"
                name="time"
                required
                defaultValue={active?.time ?? "08:00"}
              />
            </label>
            <fieldset>
              <legend>Repeat on</legend>
              <div className={styles.weekdays}>
                {weekdays.map((label, index) => (
                  <label key={label}>
                    <input
                      type="checkbox"
                      name="weekday"
                      value={index + 1}
                      defaultChecked={
                        active ? active.weekdays.includes(index + 1) : index < 5
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            {error && <p role="alert">{error}</p>}
            <button className={ui.primary} type="submit" disabled={saving}>
              {active ? "Save schedule" : "Create habit"}
            </button>
            {active && (
              <button
                className={ui.quiet}
                type="button"
                disabled={saving}
                onClick={() => {
                  if (!window.confirm("Archive this habit?")) return;
                  setSaving(true);
                  void plannerRequest(owner, "/habits/" + active.id, {
                    method: "DELETE",
                  })
                    .then(() => {
                      setEditor(undefined);
                      state.reload();
                      onChanged?.();
                    })
                    .catch(() => setError("Couldn’t archive that habit."))
                    .finally(() => setSaving(false));
                }}
              >
                Archive habit
              </button>
            )}
          </form>
        </PlannerDialog>
      )}
    </div>
  );
}
