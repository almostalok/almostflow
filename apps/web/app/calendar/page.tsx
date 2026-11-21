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
import { calendarDateTime, calendarDay, calendarInstant } from "./local-time";

type TaskOption = Pick<TaskRecord, "id" | "title">;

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
  ) {
    setBusy(true);
    setError("");
    try {
      const response = await api(block ? "/events/" + block.id : "/events", {
        method,
        headers: {
          "X-Almostflow-Account": owner,
          ...(body && { "Content-Type": "application/json" }),
          ...(block && { "If-Match": `"${block.version}"` }),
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
      onSaved(
        method === "DELETE" ? "Time block deleted." : "Time block saved.",
      );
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
    if (editing) {
      const changes = { title, taskId, startsAt, endsAt };
      if (taskId === editing.taskId && taskId && !titles.has(taskId))
        void mutate(editing, "PATCH", { title, startsAt, endsAt });
      else void mutate(editing, "PATCH", changes);
      return;
    }
    const id = draftId ?? crypto.randomUUID();
    setDraftId(id);
    void mutate(null, "POST", { id, title, taskId, startsAt, endsAt });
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
              <li key={block.id}>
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
                    aria-label={`Delete ${block.title}`}
                  >
                    Delete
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
            <p>Delete “{pendingRemoval.title}”?</p>
            <div className={styles.controls}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void mutate(pendingRemoval, "DELETE")}
              >
                Delete time block
              </button>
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
          {editing ? "Edit time block" : "Add a time block"}
        </h2>
        {error && (
          <p role="alert" className={styles.notice}>
            {error}
          </p>
        )}
        <form
          className={styles.form}
          key={editing?.id ?? "new"}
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
        const date = day || calendarDay(new Date(), account.timezone ?? "UTC");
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

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}>
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Workspace">
          <Link href="/today">Today</Link>
          <Link href="/tasks">Tasks</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <div className={styles.content}>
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
            <div className={styles.controls}>
              <label htmlFor="calendar-date">Calendar date</label>
              <input
                id="calendar-date"
                type="date"
                value={view.schedule.day}
                onChange={(event) => {
                  if (
                    !event.target.value ||
                    event.target.value === view.schedule.day
                  )
                    return;
                  setDay(event.target.value);
                  setNotice("");
                  setView({ status: "loading" });
                }}
              />
              <p id="calendar-timezone" className={styles.muted}>
                Times use {view.schedule.timezone}.
              </p>
            </div>
            <CalendarEditor
              owner={view.owner}
              schedule={view.schedule}
              tasks={view.tasks}
              onSaved={reload}
            />
          </>
        )}
      </div>
    </main>
  );
}
