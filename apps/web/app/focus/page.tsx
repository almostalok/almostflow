"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type FocusSession = {
  id: string;
  taskId: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
};
type Task = { id: string; title: string; status: string };

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

async function readFocus(): Promise<FocusSession[]> {
  const result = await api("/focus-sessions");
  if (!result.ok) throw new Error("Focus history unavailable");
  return (await result.json()).data;
}

export default function Focus() {
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<string>();
  const [clock, setClock] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const active = sessions.find(({ endedAt }) => endedAt === null);

  useEffect(() => {
    let current = true;
    void session()
      .then(async (account) => {
        if (!current) return;
        setSignedIn(!!account);
        if (!account) return;
        const [focus, taskResponse] = await Promise.all([
          readFocus(),
          api("/tasks?limit=100"),
        ]);
        const taskList = taskResponse.ok
          ? (await taskResponse.json()).data.items
          : [];
        if (current) {
          setSessions(focus);
          setTasks(taskList);
          setClock(Date.now());
        }
      })
      .catch(() => {
        if (current) setNotice("Couldn’t load focus sessions. Try again.");
      })
      .finally(() => {
        if (current) setReady(true);
      });
    return () => {
      current = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!active) return;
    const tick = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [active]);

  async function mutate(path: string, body?: object) {
    setNotice("");
    setBusy(true);
    try {
      if (!(await session())) {
        setSignedIn(false);
        return;
      }
      const response = await api(path, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body && JSON.stringify(body),
      });
      if (!response.ok) {
        if (response.status === 409) {
          setSessions(await readFocus());
          setNotice(
            "There’s already a focus session. Stop it before starting another.",
          );
          return;
        }
        throw new Error("Focus update failed");
      }
      const { data }: { data: FocusSession } = await response.json();
      setSessions((current) => [
        data,
        ...current.filter((entry) => entry.id !== data.id),
      ]);
      setClock(Date.now());
      setDraft(undefined);
    } catch {
      setNotice("Couldn’t update your timer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = draft ?? crypto.randomUUID();
    const taskId = new FormData(event.currentTarget).get("task") || null;
    setDraft(id);
    void mutate("/focus-sessions", { id, taskId });
  }

  const recent = sessions.filter(({ endedAt }) => endedAt !== null);
  const elapsed = active
    ? Math.max(0, Math.floor((clock - Date.parse(active.startedAt)) / 1000))
    : 0;

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}>
          almostflow.
        </Link>
        <Link href="/tasks">Tasks and projects</Link>
      </header>
      <div className={styles.content}>
        <h1>Focus</h1>
        {notice && (
          <p role="alert" className={styles.notice}>
            {notice}{" "}
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setNotice("");
                setAttempt((value) => value + 1);
              }}
            >
              Refresh
            </button>
          </p>
        )}
        {!ready ? (
          <p role="status">Loading your timer…</p>
        ) : !signedIn ? (
          <p>
            <Link href="/signin">Sign in</Link> to track focus time.
          </p>
        ) : (
          <div className={styles.grid}>
            <section
              className={styles.card}
              aria-label="Focus timer"
              aria-busy={busy}
            >
              <h2>Timer</h2>
              {active ? (
                <>
                  <p role="timer" aria-label="Elapsed focus time">
                    {duration(elapsed)}
                  </p>
                  <button
                    className={styles.primary}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void mutate(`/focus-sessions/${active.id}/stop`)
                    }
                  >
                    Stop session
                  </button>
                </>
              ) : (
                <form className={styles.form} onSubmit={start}>
                  <label htmlFor="focus-task">Link a task</label>
                  <select
                    id="focus-task"
                    name="task"
                    onChange={() => setDraft(undefined)}
                  >
                    <option value="">No task</option>
                    {tasks
                      .filter(({ status }) => status === "OPEN")
                      .map((task) => (
                        <option value={task.id} key={task.id}>
                          {task.title}
                        </option>
                      ))}
                  </select>
                  <div>
                    <button
                      className={styles.primary}
                      type="submit"
                      disabled={busy}
                    >
                      Start session
                    </button>
                  </div>
                </form>
              )}
            </section>
            <section className={styles.card} aria-label="Recent focus sessions">
              <h2>Recent sessions</h2>
              {recent.length ? (
                <ul className={styles.list}>
                  {recent.map((entry) => (
                    <li key={entry.id}>
                      <time dateTime={entry.startedAt}>
                        {new Date(entry.startedAt).toLocaleString()}
                      </time>
                      <span>{duration(entry.durationSeconds ?? 0)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.muted}>No finished sessions yet.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
