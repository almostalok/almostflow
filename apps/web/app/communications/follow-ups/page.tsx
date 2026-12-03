"use client";

import type {
  EmailDraftSummary,
  FollowUpReminder as Reminder,
} from "@almostflow/contracts/communications";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { calendarDateTime, calendarInstant } from "../../calendar/local-time";
import { readAll } from "../../execution-pages";
import { api, session } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";
import mail from "../communications.module.css";

type Ready = {
  status: "ready";
  owner: string;
  timezone: string;
  drafts: EmailDraftSummary[];
  reminders: Reminder[];
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
const resource = "/communications/follow-ups";

function ReminderEditor({
  view,
  reload,
}: {
  view: Ready;
  reload: (message?: string) => void;
}) {
  const { drafts, reminders, timezone, owner } = view;
  const [draftId, setDraftId] = useState(drafts[0]?.id ?? "");
  const [localTime, setLocalTime] = useState("");
  const [editing, setEditing] = useState<Reminder>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const pending = useRef<{ key: string; id: string }>(undefined);
  const dateTime = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });

  async function write(
    method: "POST" | "PATCH" | "DELETE",
    message: string,
    input?: object,
    reminder?: Reminder,
  ) {
    setError("");
    setBusy(true);
    try {
      const response = await api(
        resource + (reminder ? "/" + reminder.id : ""),
        {
          method,
          headers: {
            "X-Almostflow-Account": owner,
            ...(input && { "Content-Type": "application/json" }),
            ...(reminder && { "If-Match": '"' + reminder.version + '"' }),
          },
          body: input ? JSON.stringify(input) : undefined,
        },
      );
      if (response.status === 409 || response.status === 404) {
        setConflict(true);
        setError(
          "This reminder or its draft changed. Reload to see the current version.",
        );
        return;
      }
      if (!response.ok) throw new Error("Reminder write failed");
      reload(message);
    } catch {
      setError("Couldn’t save the reminder change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dueAt = calendarInstant(localTime, timezone);
    if (!dueAt) {
      setError("Choose a valid date and time in " + timezone + ".");
      return;
    }
    if (editing) {
      void write("PATCH", "Reminder rescheduled.", { dueAt }, editing);
      return;
    }
    const key = draftId + "/" + dueAt;
    if (pending.current?.key !== key)
      pending.current = { key, id: crypto.randomUUID() };
    void write("POST", "Reminder scheduled.", {
      id: pending.current.id,
      draftId,
      dueAt,
    });
  }

  function edit(reminder: Reminder) {
    setEditing(reminder);
    setDraftId(reminder.draftId);
    setLocalTime(calendarDateTime(new Date(reminder.dueAt), timezone));
    setError("");
  }

  return (
    <div className={mail.layout}>
      <section className={styles.card} aria-labelledby="schedule-reminder">
        <h2 id="schedule-reminder">
          {editing ? "Reschedule reminder" : "Schedule a reminder"}
        </h2>
        {error && (
          <p role="alert" className={styles.notice}>
            {error}
          </p>
        )}
        {conflict && (
          <button type="button" onClick={() => reload()}>
            Reload reminders
          </button>
        )}
        {drafts.length ? (
          <form className={styles.form} onSubmit={submit}>
            <label htmlFor="reminder-draft">Email draft</label>
            <select
              id="reminder-draft"
              value={draftId}
              required
              disabled={busy || !!editing}
              onChange={(event) => setDraftId(event.target.value)}
            >
              {drafts.map((draft) => (
                <option key={draft.id} value={draft.id}>
                  {draft.subject || "(No subject)"}
                </option>
              ))}
            </select>
            <label htmlFor="reminder-date">Due date and time</label>
            <input
              id="reminder-date"
              type="datetime-local"
              required
              value={localTime}
              disabled={busy}
              onChange={(event) => setLocalTime(event.target.value)}
            />
            <p className={styles.muted}>Time zone: {timezone}</p>
            <div className={styles.controls}>
              <button
                className={styles.primary}
                type="submit"
                disabled={busy || conflict}
              >
                {editing ? "Save new time" : "Schedule reminder"}
              </button>
              {editing && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(undefined);
                    setLocalTime("");
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        ) : (
          <p>
            <Link href="/communications/drafts">Create an email draft</Link> to
            schedule a reminder.
          </p>
        )}
      </section>

      <section className={styles.card} aria-labelledby="saved-reminders">
        <h2 id="saved-reminders">Reminders</h2>
        {reminders.length ? (
          <ul className={styles.list}>
            {reminders.map((reminder) => {
              const draft = drafts.find(({ id }) => id === reminder.draftId);
              const done = reminder.status === "DONE";
              return (
                <li key={reminder.id}>
                  <div className={mail.thread}>
                    <h3>{draft?.subject || "(No subject)"}</h3>
                    <time dateTime={reminder.dueAt}>
                      {dateTime.format(new Date(reminder.dueAt))}
                    </time>
                    <span className={styles.muted}>
                      {done ? "Done" : "Pending"}
                    </span>
                  </div>
                  <div className={styles.controls}>
                    <button
                      type="button"
                      disabled={busy || conflict}
                      onClick={() => edit(reminder)}
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      disabled={busy || conflict}
                      onClick={() =>
                        void write(
                          "PATCH",
                          done ? "Reminder reopened." : "Reminder marked done.",
                          { status: done ? "PENDING" : "DONE" },
                          reminder,
                        )
                      }
                    >
                      {done ? "Reopen" : "Mark done"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || conflict}
                      onClick={() => {
                        if (window.confirm("Delete this reminder?"))
                          void write(
                            "DELETE",
                            "Reminder deleted.",
                            undefined,
                            reminder,
                          );
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No scheduled reminders.</p>
        )}
      </section>
    </div>
  );
}

export default function FollowUps() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const [drafts, reminders] = await Promise.all([
          readAll<EmailDraftSummary>(
            "/communications/drafts",
            account.id,
            signal,
          ),
          readAll<Reminder>(resource, account.id, signal),
        ]);
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            timezone: account.timezone ?? "UTC",
            drafts,
            reminders,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  function reload(message = "") {
    setView({ status: "loading" });
    setNotice(message);
    setAttempt((value) => value + 1);
  }

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/">
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/communications">Communications</Link>
          <Link href="/communications/drafts">Drafts</Link>
        </nav>
      </header>
      <div className={styles.content}>
        <h1>Follow-up reminders</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading reminders…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your reminders.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load reminders.</p>
            <button type="button" onClick={() => reload()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <ReminderEditor view={view} reload={reload} />
        )}
      </div>
    </main>
  );
}
