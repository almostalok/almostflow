"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CardScroll } from "../card-scroll";
import type {
  CalendarDayRecord,
  ExecutionPage,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import {
  availableSlot,
  calendarDateTime,
  shiftCalendarDay,
  todayTasks,
} from "@almostflow/contracts/planner";
import { plannerRequest } from "../planner-client";
import styles from "../planner.module.css";

export function TaskList({
  items,
  onComplete,
  onOpen,
  planning = false,
}: {
  items: TaskRecord[];
  onComplete: (task: TaskRecord) => void;
  onOpen?: (task: TaskRecord) => void;
  planning?: boolean;
}) {
  return (
    <CardScroll kind="tasks" label="planner tasks">
      <ul className={styles.rows}>
        {items.map((task) => (
          <li
            key={task.id}
            className={styles.taskRow}
            data-completed={task.status === "COMPLETED"}
          >
            <label className={styles.inline}>
              <input
                type="checkbox"
                checked={task.status === "COMPLETED"}
                disabled={planning || task.status === "COMPLETED"}
                onChange={() => onComplete(task)}
              />
              <span>{task.title}</span>
            </label>
            {onOpen && (
              <button
                type="button"
                className={styles.quiet}
                disabled={planning}
                aria-label={"Plan " + task.title}
                onClick={() => onOpen(task)}
              >
                Plan
              </button>
            )}
          </li>
        ))}
      </ul>
    </CardScroll>
  );
}

export function AddTask({
  onAdd,
  compact = false,
}: {
  onAdd: (title: string) => Promise<boolean>;
  compact?: boolean;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      if (await onAdd(title.trim())) setTitle("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={styles.capture} data-compact={compact} onSubmit={submit}>
      {compact && <span aria-hidden="true">+</span>}
      <input
        className={styles.field}
        value={title}
        maxLength={200}
        required
        id={compact ? "today-input" : undefined}
        aria-label="Add a task"
        placeholder={compact ? "Add task" : "Add a task"}
        onChange={(event) => setTitle(event.target.value)}
      />
      {(!compact || !!title.trim()) && (
        <button className={styles.primary} disabled={busy} type="submit">
          Add
        </button>
      )}
    </form>
  );
}

export function TaskPlanner({
  owner,
  today,
  initial,
  revision,
  pendingCompletions,
  syncStatus,
  openUpcoming,
  onChange,
  onComplete,
  onAdd,
}: {
  owner: string;
  today: TodayRecord;
  initial?: TaskRecord;
  revision: number;
  pendingCompletions: string[];
  syncStatus: string;
  openUpcoming: boolean;
  onChange: () => void;
  onComplete: (task: TaskRecord) => void;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const [tab, setTab] = useState<"Today" | "Inbox" | "Upcoming">(
    openUpcoming ? "Upcoming" : "Today",
  );
  const [selected, setSelected] = useState(initial);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<{ tab: string; items: TaskRecord[] }>();
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const [estimate, setEstimate] = useState("");
  const [slot, setSlot] = useState<{
    startsAt: string;
    endsAt: string;
  } | null>();
  const reservation = useRef<string | undefined>(undefined);
  const details = useRef<HTMLHeadingElement>(null);
  const focusDetails = useRef(false);
  const [refresh, setRefresh] = useState(0);
  const completionKey = pendingCompletions.join(",");
  useEffect(() => {
    if (tab === "Today") return;
    const controller = new AbortController();
    setLoadError(false);
    void (async () => {
      const items: TaskRecord[] = [];
      let cursor: string | null = null;
      do {
        const parameters = new URLSearchParams({ limit: "100" });
        if (tab === "Inbox") parameters.set("planned", "inbox");
        if (cursor) parameters.set("cursor", cursor);
        const page: ExecutionPage<TaskRecord> = await plannerRequest(
          owner,
          "/tasks?" + parameters,
          { signal: controller.signal },
        );
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      if (!controller.signal.aborted)
        setRemote({
          tab,
          items:
            tab === "Upcoming"
              ? items.filter(
                  ({ plannedDay, status }) =>
                    status === "OPEN" && plannedDay && plannedDay > today.day,
                )
              : items,
        });
    })().catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [owner, tab, refresh, today.day, revision, completionKey]);
  const { priorities, anytime } = todayTasks(today);
  const matching = (items: TaskRecord[]) =>
    items.filter(({ title }) =>
      title.toLowerCase().includes(query.trim().toLowerCase()),
    );
  const remoteMatches =
    remote?.tab === tab
      ? matching(
          remote.items.filter(({ id }) => !pendingCompletions.includes(id)),
        )
      : undefined;
  const current =
    selected &&
    [...priorities, ...anytime, ...(remote?.items ?? [])].find(
      ({ id }) => id === selected.id,
    );
  const task =
    current && selected && BigInt(current.version) > BigInt(selected.version)
      ? current
      : selected;
  useEffect(() => {
    if (focusDetails.current && details.current) {
      focusDetails.current = false;
      details.current.focus({ preventScroll: true });
      if (window.matchMedia("(max-width: 620px)").matches)
        details.current.scrollIntoView({ block: "start", inline: "nearest" });
    }
  }, [selected]);
  const resetSlot = () => {
    reservation.current = undefined;
    setSlot(undefined);
  };
  function choose(item: TaskRecord) {
    if (busy) return;
    if (item === selected) details.current?.focus();
    else focusDetails.current = true;
    setSelected(item);
    setDate(item.plannedDay ?? today.day);
    resetSlot();
    setNotice("");
    setEstimate(String(item.estimatedMinutes ?? 30));
  }
  function complete(item: TaskRecord) {
    onComplete(item);
    if (item.id === selected?.id) {
      setSelected(undefined);
      resetSlot();
    }
  }
  async function act(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await operation();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Couldn’t save the change. Try again.",
      );
      if (task) {
        await plannerRequest<TaskRecord>(owner, "/tasks/" + task.id)
          .then(setSelected)
          .catch(() => {});
      }
      onChange();
    } finally {
      setBusy(false);
    }
  }
  function plan(day: string | null) {
    if (!task || day === "") return;
    void act(async () => {
      const result = await plannerRequest<TaskRecord>(
        owner,
        "/tasks/" + task.id,
        {
          method: "PATCH",
          version: task.version,
          body: { plannedDay: day },
        },
      );
      setSelected(result);
      setDate(day ?? today.day);
      resetSlot();
      setRefresh((value) => value + 1);
      onChange();
      setNotice(day ? "Task scheduled for " + day + "." : "Moved to Inbox.");
    });
  }
  function reserve() {
    if (!task?.plannedDay) return;
    const day = task.plannedDay;
    void act(async () => {
      const schedule = await plannerRequest<CalendarDayRecord>(
        owner,
        "/events?day=" + day,
      );
      reservation.current = undefined;
      setSlot(availableSlot(day, today.timezone, task, schedule.items));
    });
  }
  function confirm() {
    if (!task?.plannedDay || !slot) return;
    const day = task.plannedDay;
    void act(async () => {
      const schedule = await plannerRequest<CalendarDayRecord>(
        owner,
        "/events?day=" + day,
      );
      const conflict = schedule.items.find(
        (event) => event.startsAt < slot.endsAt && event.endsAt > slot.startsAt,
      );
      if (conflict) {
        if (conflict.id === reservation.current) {
          resetSlot();
          onChange();
          setNotice("Time block reserved.");
        } else {
          resetSlot();
          setNotice(
            "That slot overlaps " + conflict.title + ". Find another slot.",
          );
        }
        return;
      }
      reservation.current ??= crypto.randomUUID();
      await plannerRequest(owner, "/events", {
        method: "POST",
        body: {
          id: reservation.current,
          ...slot,
          title: task.title,
          taskId: task.id,
        },
      });
      resetSlot();
      onChange();
      setNotice("Time block reserved.");
    });
  }

  return (
    <div className={styles.details}>
      <section className={styles.card + " " + styles.taskPlannerList}>
        <div className={styles.segmented} aria-label="Task views">
          {(["Today", "Inbox", "Upcoming"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === tab}
              onClick={() => {
                setTab(value);
                setQuery("");
              }}
            >
              {value}
            </button>
          ))}
        </div>
        <div className={styles.capture}>
          <input
            className={styles.field}
            type="search"
            aria-label="Search To-do"
            placeholder="Search tasks"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {tab === "Today" ? (
          <>
            <h3>Priorities</h3>
            <TaskList
              items={matching(priorities)}
              onComplete={complete}
              onOpen={choose}
              planning={busy}
            />
            <h3>Anytime today</h3>
            <TaskList
              items={matching(anytime)}
              onComplete={complete}
              onOpen={choose}
              planning={busy}
            />
            {!priorities.length && !anytime.length && (
              <p className={styles.muted}>Nothing planned for today yet.</p>
            )}
          </>
        ) : remoteMatches ? (
          remoteMatches.length ? (
            <TaskList
              items={remoteMatches}
              onComplete={complete}
              onOpen={choose}
              planning={busy}
            />
          ) : (
            <p>
              {query.trim()
                ? "No matching tasks."
                : "No " + tab.toLowerCase() + " tasks."}
            </p>
          )
        ) : (
          !loadError && <p role="status">Loading tasks…</p>
        )}
        {loadError && tab !== "Today" && (
          <p role="alert">
            Couldn’t load tasks.{" "}
            <button
              type="button"
              className={styles.quiet}
              onClick={() => setRefresh((value) => value + 1)}
            >
              Retry tasks
            </button>
          </p>
        )}
        <AddTask onAdd={onAdd} />
        {syncStatus && <p role="status">{syncStatus}</p>}
      </section>
      <section className={styles.card + " " + styles.taskDetails}>
        {task ? (
          <>
            <h3 ref={details} tabIndex={-1}>
              {task.title}
            </h3>
            <p className={styles.muted}>
              {task.plannedDay ? "Planned " + task.plannedDay : "Unplanned"}
              {task.dueAt &&
                " · Due " +
                  calendarDateTime(
                    new Date(task.dueAt),
                    today.timezone,
                  ).replace("T", " ")}
            </p>
            <form
              className={styles.inline}
              onSubmit={(event) => {
                event.preventDefault();
                void act(async () => {
                  const updated = await plannerRequest<TaskRecord>(
                    owner,
                    "/tasks/" + task.id,
                    {
                      method: "PATCH",
                      version: task.version,
                      body: { estimatedMinutes: Number(estimate) },
                    },
                  );
                  setSelected(updated);
                  resetSlot();
                  onChange();
                  setNotice("Estimate saved.");
                });
              }}
            >
              <label htmlFor="task-estimate">Estimate (min)</label>
              <input
                className={styles.field}
                id="task-estimate"
                type="number"
                required
                min={1}
                max={1440}
                value={estimate}
                onChange={(event) => setEstimate(event.target.value)}
              />
              <button type="submit" className={styles.quiet} disabled={busy}>
                Save estimate
              </button>
            </form>
            <div className={styles.inline}>
              <button
                className={styles.quiet}
                type="button"
                disabled={busy}
                onClick={() => plan(today.day)}
              >
                Today
              </button>
              <button
                className={styles.quiet}
                type="button"
                disabled={busy}
                onClick={() => plan(shiftCalendarDay(today.day, 1))}
              >
                Tomorrow
              </button>
              <button
                className={styles.quiet}
                type="button"
                disabled={busy}
                onClick={() => plan(null)}
              >
                Move to Inbox
              </button>
            </div>
            <p className={styles.inline}>
              <label htmlFor="task-plan-date">Pick a date</label>
              <input
                className={styles.field}
                id="task-plan-date"
                type="date"
                min="0001-01-01"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
              <button
                className={styles.quiet}
                disabled={busy || !date}
                type="button"
                onClick={() => plan(date)}
              >
                Set date
              </button>
            </p>
            <button
              className={styles.primary}
              type="button"
              disabled={busy || !task.plannedDay || task.status === "COMPLETED"}
              onClick={reserve}
            >
              Find a slot
            </button>
            {!task.plannedDay && (
              <p className={styles.muted}>
                Pick a planned date to find a slot.
              </p>
            )}
            {slot === null && (
              <p>No open slots fit the estimate between 08:00 and 22:00.</p>
            )}
            {slot && (
              <p className={styles.inline}>
                <span>
                  {calendarDateTime(
                    new Date(slot.startsAt),
                    today.timezone,
                  ).slice(11)}
                  –
                  {calendarDateTime(
                    new Date(slot.endsAt),
                    today.timezone,
                  ).slice(11)}
                </span>
                <button
                  type="button"
                  className={styles.quiet}
                  disabled={busy}
                  onClick={confirm}
                >
                  Reserve a slot
                </button>
              </p>
            )}
          </>
        ) : (
          <p className={styles.muted}>
            Select a task to pick its day or reserve a time.
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
      </section>
    </div>
  );
}
