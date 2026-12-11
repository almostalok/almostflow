"use client";
import type {
  CalendarEventRecord as Block,
  CalendarDayRecord as Schedule,
  ExecutionPage,
  TaskRecord,
} from "@almostflow/contracts/execution";
import {
  calendarDateTime,
  calendarInstant,
  blockKey,
  calendarSources,
  calendarKinds,
} from "@almostflow/contracts/planner";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../identity-api";
import { plannerRequest } from "../planner-client";
import styles from "../tasks/workspace.module.css";
type TaskOption = Pick<TaskRecord, "id" | "title">;

export async function taskOptions(owner: string, signal: AbortSignal) {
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

export function CalendarEditor({
  owner,
  schedule,
  tasks,
  onSaved,
  initialBlock,
  initialStart,
  onClose,
}: {
  owner: string;
  schedule: Schedule;
  tasks: TaskOption[];
  onSaved: (message: string) => void;
  initialBlock?: Block;
  initialStart: string;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<Block | null>(initialBlock ?? null);
  const [pendingRemoval, setPendingRemoval] = useState<Block | null>(null);
  const [draftId, setDraftId] = useState<string>();
  const [frequency, setFrequency] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const overlapConfirmation = useRef("");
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
    const source = form.get("source");
    const kind = form.get("kind");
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
    const conflicts = schedule.items.filter(
      (block) =>
        (!editing || blockKey(block) !== blockKey(editing)) &&
        block.startsAt < endsAt &&
        block.endsAt > startsAt,
    );
    const fingerprint = JSON.stringify([
      startsAt,
      endsAt,
      conflicts.map(blockKey),
    ]);
    if (conflicts.length && overlapConfirmation.current !== fingerprint) {
      overlapConfirmation.current = fingerprint;
      setError(
        "Overlaps " +
          conflicts.map(({ title }) => title).join(", ") +
          ". Save again to keep both blocks.",
      );
      return;
    }
    if (editing) {
      const changes = { title, taskId, startsAt, endsAt, source, kind };
      if (taskId === editing.taskId && taskId && !titles.has(taskId))
        void mutate(editing, "PATCH", {
          title,
          startsAt,
          endsAt,
          source,
          kind,
        });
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
      source,
      kind,
      ...(frequency && { repeat: { frequency, until } }),
    });
  }

  return (
    <div className={styles.grid}>
      {editing && (
        <section
          className={styles.card}
          aria-labelledby="calendar-blocks"
          aria-busy={busy}
        >
          <h2 id="calendar-blocks">Time blocks</h2>
          {editing ? (
            <ul className={styles.list}>
              {[editing].map((block) => (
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
      )}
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
        {editing && (
          <label className={styles.controls}>
            <input
              type="checkbox"
              checked={editing.completed}
              disabled={busy}
              onChange={(event) => {
                const completed = event.target.checked;
                setBusy(true);
                setError("");
                void plannerRequest(
                  owner,
                  "/events/" + editing.id + "/completion",
                  {
                    method: "PUT",
                    body: { completed, occurrenceDay: editing.recurrence?.day },
                  },
                )
                  .then(() => {
                    setEditing({ ...editing, completed });
                    onSaved?.(
                      completed
                        ? "Time block completed."
                        : "Time block reopened.",
                    );
                  })
                  .catch(() =>
                    setError("Couldn’t update that check-off. Try again."),
                  )
                  .finally(() => setBusy(false));
              }}
            />
            Complete this time block
          </label>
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
                : initialStart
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
                : (() => {
                    const start = calendarInstant(
                      initialStart,
                      schedule.timezone,
                    );
                    return start
                      ? calendarDateTime(
                          new Date(Date.parse(start) + 30 * 60_000),
                          schedule.timezone,
                        )
                      : "";
                  })()
            }
          />
          <label htmlFor="block-source">Calendar</label>
          <select
            id="block-source"
            name="source"
            disabled={busy}
            defaultValue={editing?.source ?? "PERSONAL"}
          >
            {Object.entries(calendarSources).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          <label htmlFor="block-kind">Event type</label>
          <select
            id="block-kind"
            name="kind"
            disabled={busy}
            defaultValue={editing?.kind ?? "BLOCK"}
          >
            {Object.entries(calendarKinds).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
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
            <button disabled={busy} type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
