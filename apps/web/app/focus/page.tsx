"use client";

import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { Icon } from "../ui-icon";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import focusStyles from "./focus.module.css";

type FocusSession = {
  id: string;
  taskId: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
};
type Task = { id: string; title: string; status: string };

function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${minutes}:${remainder}` : `${minutes}:${remainder}`;
}

async function readFocus(owner: string): Promise<FocusSession[]> {
  const result = await api("/focus-sessions", {
    headers: { "X-Almostflow-Account": owner },
  });
  if (!result.ok) throw new Error("Focus history unavailable");
  return (await result.json()).data;
}

export default function Focus() {
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [owner, setOwner] = useState<string>();
  const [timezone, setTimezone] = useState("UTC");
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
        setOwner(account.id);
        setTimezone(account.timezone ?? "UTC");
        const [focus, taskResponse] = await Promise.all([
          readFocus(account.id),
          api("/tasks?limit=100", {
            headers: { "X-Almostflow-Account": account.id },
          }),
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
    if (!owner || busy) return;
    setNotice("");
    setBusy(true);
    try {
      if ((await session())?.id !== owner) {
        setSignedIn(false);
        return;
      }
      const response = await api(path, {
        method: "POST",
        headers: {
          "X-Almostflow-Account": owner,
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });
      if (!response.ok) {
        if (response.status === 409) {
          setSessions(await readFocus(owner));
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
  const activeTask = tasks.find(({ id }) => active?.taskId === id);
  const timestamp = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <Link href="/tasks">Tasks and projects</Link>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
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
              <div className={focusStyles.timerHead}>
                <h2>Timer</h2>
                <span className={focusStyles.badge} data-running={!!active}>
                  {active ? "In progress" : "Ready"}
                </span>
              </div>
              <div className={focusStyles.readout}>
                <p
                  className={focusStyles.elapsed}
                  role="timer"
                  aria-label="Elapsed focus time"
                >
                  {duration(elapsed)}
                </p>
                {activeTask && <p>{activeTask.title}</p>}
              </div>
              {active ? (
                <div className={focusStyles.action}>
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
                </div>
              ) : (
                <form className={styles.form} onSubmit={start}>
                  <label htmlFor="focus-task">
                    Link a task <span className={styles.muted}>· optional</span>
                  </label>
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
                <ul className={`${styles.list} ${focusStyles.history}`}>
                  {recent.map((entry) => (
                    <li key={entry.id}>
                      <time dateTime={entry.startedAt}>
                        {timestamp.format(new Date(entry.startedAt))}
                      </time>
                      <strong>{duration(entry.durationSeconds ?? 0)}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={focusStyles.noHistory}>
                  <Icon name="timer" size={24} />
                  <p>Finished sessions appear here.</p>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
