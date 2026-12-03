"use client";

import type {
  CalendarEventRecord as Block,
  CalendarDayRecord as Schedule,
  ExecutionPage,
  TaskRecord,
} from "@almostflow/contracts/execution";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import { GoogleCalendarPanel } from "./google-calendar-panel";
import calendar from "./calendar.module.css";
import {
  calendarDateTime,
  calendarDay,
  calendarInstant,
  calendarWeek,
  shiftCalendarDay,
} from "./local-time";

type TaskOption = Pick<TaskRecord, "id" | "title">;

function blockKey(block: Block) {
  return block.recurrence ? block.id + "." + block.recurrence.day : block.id;
}

type View =
  | { status: "loading" | "signedOut" | "error" }
  | { status: "ready"; owner: string; schedule: Schedule; tasks: TaskOption[] };

async function taskOptions(owner: string, signal: AbortSignal) {
  const tasks: TaskOption[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const response = await api("/tasks?" + query, {
      headers: { "X-Almostflow-Account": owner },
      signal,
    });
    if (!response.ok) throw new Error("Task choices unavailable");
    const { data }: { data: ExecutionPage<TaskRecord> } = await response.json();
    tasks.push(...data.items.map(({ id, title }) => ({ id, title })));
    cursor = data.nextCursor;
  } while (cursor);
  return tasks;
}

function CalendarEditor({
  owner,
  schedule,
  tasks,
  onSaved,
}: {
  owner: string;
  schedule: Schedule;
  tasks: TaskOption[];
  onSaved: (message: string) => void;
}) {
  const [editing, setEditing] = useState<Block | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<Block | null>(null);
  const [draftId, setDraftId] = useState<string>();
  const [frequency, setFrequency] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editorHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (editing) editorHeading.current?.focus();
  }, [editing]);
  const label = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: schedule.timezone,
  });
  const titles = new Map(tasks.map(({ id, title }) => [id, title]));

  function edit(block: Block | null) {
    setError("");
    setPendingRemoval(null);
    setEditing(block);
  }

  async function mutate(
    block: Block | null,
    method: "POST" | "PATCH" | "DELETE",
    body?: object,
    wholeSeries = false,
  ) {
    setBusy(true);
    setError("");
    try {
      const path = block ? "/events/" + block.id : "/events";
      const occurrence = wholeSeries ? undefined : block?.recurrence;
      const target = occurrence
        ? path + "/occurrences/" + occurrence.day
        : path;
      const version = wholeSeries
        ? block?.recurrence?.seriesVersion
        : block?.version;
      const response = await api(target, {
        method,
        headers: {
          "X-Almostflow-Account": owner,
          ...(body && { "Content-Type": "application/json" }),
          ...(version && { "If-Match": `"${version}"` }),
        },
        body: body && JSON.stringify(body),
      });
      if (!response.ok) {
        if (response.status === 409) {
          onSaved(
            "The calendar changed. Review the latest schedule and try again.",
          );
          return;
        }
        if (response.status === 401) {
          onSaved("Sign in again to change the calendar.");
          return;
        }
        setError(
          response.status === 404
            ? "The block or linked task is no longer available."
            : "Couldn’t save this calendar change. Check the details and try again.",
        );
        return;
      }
      if (method !== "DELETE") onSaved("Time block saved.");
      else if (wholeSeries) onSaved("Series deleted.");
      else if (occurrence) onSaved("Occurrence cancelled.");
      else onSaved("Time block deleted.");
    } catch {
      setError("Couldn’t reach the calendar. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const start = String(form.get("startsAt") ?? "");
    const end = String(form.get("endsAt") ?? "");
    const taskId = String(form.get("task") ?? "") || null;
    const toInstant = (value: string, existing?: string) => {
      if (
        existing &&
        calendarDateTime(new Date(existing), schedule.timezone) === value
      )
        return existing;
      return calendarInstant(value, schedule.timezone);
    };
    const startsAt = toInstant(start, editing?.startsAt);
    const endsAt = toInstant(end, editing?.endsAt);
    if (
      !title ||
      !startsAt ||
      !endsAt ||
      Date.parse(endsAt) <= Date.parse(startsAt)
    ) {
      setError(
        "Enter a title and valid local times. The end must follow the start.",
      );
      return;
    }
    if (
      (editing ? editing.recurrence : frequency) &&
      Date.parse(endsAt) - Date.parse(startsAt) > 86_400_000
    ) {
      setError("A recurring block can last up to 24 hours.");
      return;
    }
    if (editing) {
      const changes = { title, taskId, startsAt, endsAt };
      if (taskId === editing.taskId && taskId && !titles.has(taskId))
        void mutate(editing, "PATCH", { title, startsAt, endsAt });
      else void mutate(editing, "PATCH", changes);
      return;
    }
    const id = draftId ?? crypto.randomUUID();
    setDraftId(id);
    const until = String(form.get("repeatUntil") ?? "") || null;
    if (frequency && until && until < start.slice(0, 10)) {
      setError("The last date must be on or after the first start date.");
      return;
    }
    void mutate(null, "POST", {
      id,
      title,
      taskId,
      startsAt,
      endsAt,
      ...(frequency && { repeat: { frequency, until } }),
    });
  }

  return (
    <div className={styles.grid}>
      <section
        className={styles.card}
        aria-labelledby="calendar-blocks"
        aria-busy={busy}
      >
        <h2 id="calendar-blocks">Time blocks</h2>
        {schedule.items.length ? (
          <ul className={styles.list}>
            {schedule.items.map((block) => (
              <li key={blockKey(block)}>
                <div>
                  <strong>{block.title}</strong>
                  <div className={styles.muted}>
                    <time dateTime={block.startsAt}>
                      {label.format(new Date(block.startsAt))}
                    </time>
                    {" – "}
                    <time dateTime={block.endsAt}>
                      {label.format(new Date(block.endsAt))}
                    </time>
                  </div>
                  {block.taskId && (
                    <div className={styles.muted}>
                      {titles.get(block.taskId) ?? "Linked task unavailable"}
                    </div>
                  )}
                  {block.recurrence && (
                    <div className={styles.muted}>
                      Repeats {block.recurrence.frequency.toLowerCase()}
                    </div>
                  )}
                </div>
                <div className={styles.controls}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => edit(block)}
                    aria-label={`Edit ${block.title}`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setPendingRemoval(block);
                    }}
                    aria-label={`${block.recurrence ? "Remove" : "Delete"} ${block.title}`}
                  >
                    {block.recurrence ? "Remove" : "Delete"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>No time blocks for this date.</p>
        )}
        {pendingRemoval && (
          <div className={styles.notice}>
            <p>
              {pendingRemoval.recurrence
                ? `Remove one occurrence or the entire series for “${pendingRemoval.title}”?`
                : `Delete “${pendingRemoval.title}”?`}
            </p>
            <div className={styles.controls}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void mutate(pendingRemoval, "DELETE")}
              >
                {pendingRemoval.recurrence
                  ? "Cancel this occurrence"
                  : "Delete time block"}
              </button>
              {pendingRemoval.recurrence && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void mutate(pendingRemoval, "DELETE", undefined, true)
                  }
                >
                  Delete entire series
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingRemoval(null)}
              >
                Keep time block
              </button>
            </div>
          </div>
        )}
      </section>
      <section className={styles.card} aria-labelledby="calendar-edit">
        <h2 id="calendar-edit" tabIndex={-1} ref={editorHeading}>
          {editing?.recurrence
            ? "Edit occurrence"
            : editing
              ? "Edit time block"
              : "Add a time block"}
        </h2>
        {error && (
          <p role="alert" className={styles.notice}>
            {error}
          </p>
        )}
        <form
          className={styles.form}
          key={editing ? blockKey(editing) : "new"}
          onSubmit={submit}
        >
          <label htmlFor="block-title">Title</label>
          <input
            id="block-title"
            name="title"
            required
            maxLength={200}
            disabled={busy}
            defaultValue={editing?.title}
          />
          <label htmlFor="block-start">Start</label>
          <input
            id="block-start"
            name="startsAt"
            type="datetime-local"
            aria-describedby="calendar-timezone"
            required
            disabled={busy}
            defaultValue={
              editing
                ? calendarDateTime(
                    new Date(editing.startsAt),
                    schedule.timezone,
                  )
                : schedule.day + "T09:00"
            }
          />
          <label htmlFor="block-end">End</label>
          <input
            id="block-end"
            name="endsAt"
            type="datetime-local"
            aria-describedby="calendar-timezone"
            required
            disabled={busy}
            defaultValue={
              editing
                ? calendarDateTime(new Date(editing.endsAt), schedule.timezone)
                : schedule.day + "T10:00"
            }
          />
          <label htmlFor="block-task">Linked task</label>
          <select
            id="block-task"
            name="task"
            disabled={busy}
            defaultValue={editing?.taskId ?? ""}
          >
            <option value="">No linked task</option>
            {editing?.taskId && !titles.has(editing.taskId) && (
              <option value={editing.taskId}>Linked task unavailable</option>
            )}
            {tasks.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
          {!editing && (
            <>
              <label htmlFor="block-repeat">Repeat</label>
              <select
                id="block-repeat"
                value={frequency}
                disabled={busy}
                onChange={(event) => setFrequency(event.target.value)}
              >
                <option value="">Doesn’t repeat</option>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
              </select>
              {frequency && (
                <>
                  <label htmlFor="block-repeat-until">
                    Last date (optional)
                  </label>
                  <input
                    id="block-repeat-until"
                    type="date"
                    name="repeatUntil"
                    disabled={busy}
                  />
                </>
              )}
            </>
          )}
          <div className={styles.controls}>
            <button className={styles.primary} disabled={busy} type="submit">
              {editing ? "Save changes" : "Add time block"}
            </button>
            {editing && (
              <button disabled={busy} type="button" onClick={() => edit(null)}>
                Cancel edit
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}

function requestedDay() {
  const value = new URLSearchParams(window.location.search).get("day") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return "";
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value)
    ? value
    : "";
}

export default function Calendar() {
  const [day, setDay] = useState("");
  const [view, setView] = useState<View>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const date =
          day ||
          requestedDay() ||
          calendarDay(new Date(), account.timezone ?? "UTC");
        const response = await api(
          "/events?" + new URLSearchParams({ day: date }),
          {
            headers: { "X-Almostflow-Account": account.id },
            signal,
          },
        );
        if (signal.aborted) return;
        if (response.status === 401) {
          setView({ status: "signedOut" });
          return;
        }
        if (!response.ok) throw new Error("Calendar unavailable");
        const { data }: { data: Schedule } = await response.json();
        const tasks = await taskOptions(account.id, signal);
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            schedule: data,
            tasks,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [attempt, day]);

  function reload(message = "") {
    setNotice(message);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  const schedule = view.status === "ready" ? view.schedule : null;
  const selected = day || schedule?.day || "";
  const today = schedule ? calendarDay(new Date(), schedule.timezone) : "";
  const loadingDay = schedule !== null && selected !== schedule.day;
  const formatter = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" });
  const dateAt = (value: string) => new Date(value + "T00:00:00Z");

  function selectDay(value: string) {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      value >= "0001-01-01" &&
      value !== selected
    ) {
      setNotice("");
      setDay(value);
    }
  }

  return (
    <main className={styles.shell}>
      <a href="#calendar-content" className={styles.skipLink}>
        Skip to calendar
      </a>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}>
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/tasks">Tasks</Link>
          <Link href="/plan">Plan</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <div className={styles.content} id="calendar-content" tabIndex={-1}>
        <h1>Calendar</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && (
          <p role="status">Loading your calendar…</p>
        )}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your calendar.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your calendar.</p>
            <button type="button" onClick={() => reload()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <>
            <section
              className={calendar.navigation}
              aria-label="Calendar dates"
            >
              <div className={calendar.toolbar}>
                <div>
                  <h2>
                    {formatter({ dateStyle: "full" }).format(dateAt(selected))}
                  </h2>
                  <p id="calendar-timezone" className={styles.muted}>
                    {view.schedule.timezone}
                  </p>
                </div>
                <div className={styles.controls}>
                  <button type="button" onClick={() => selectDay(today)}>
                    Today
                  </button>
                  <label htmlFor="calendar-date">Jump to date</label>
                  <input
                    id="calendar-date"
                    type="date"
                    min="0001-01-01"
                    max="9999-12-31"
                    value={selected}
                    onChange={(event) => selectDay(event.target.value)}
                  />
                </div>
              </div>
              <div className={calendar.week}>
                <button
                  type="button"
                  aria-label="Previous week"
                  disabled={shiftCalendarDay(selected, -7) < "0001-01-01"}
                  onClick={() => selectDay(shiftCalendarDay(selected, -7))}
                >
                  <span aria-hidden="true">‹</span>
                </button>
                <div
                  className={calendar.days}
                  role="group"
                  aria-label="Days of the week"
                >
                  {calendarWeek(selected).map((value) => {
                    const date = dateAt(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        disabled={
                          !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
                          value < "0001-01-01"
                        }
                        aria-label={formatter({ dateStyle: "full" }).format(
                          date,
                        )}
                        aria-current={value === today ? "date" : undefined}
                        aria-pressed={value === selected}
                        onClick={() => selectDay(value)}
                      >
                        <span>
                          {formatter({ weekday: "short" }).format(date)}
                        </span>
                        <strong>
                          {formatter({ day: "numeric" }).format(date)}
                        </strong>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  aria-label="Next week"
                  disabled={
                    !/^\d{4}-\d{2}-\d{2}$/.test(shiftCalendarDay(selected, 7))
                  }
                  onClick={() => selectDay(shiftCalendarDay(selected, 7))}
                >
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            </section>
            {loadingDay ? (
              <p role="status">Loading time blocks…</p>
            ) : (
              <CalendarEditor
                key={view.schedule.day}
                owner={view.owner}
                schedule={view.schedule}
                tasks={view.tasks}
                onSaved={reload}
              />
            )}
            <GoogleCalendarPanel
              key={view.owner}
              owner={view.owner}
              timezone={view.schedule.timezone}
            />
          </>
        )}
      </div>
    </main>
  );
}
