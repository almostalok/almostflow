"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { readAll } from "../execution-pages";
import { plannerRequest } from "../planner-client";
import { WorkspaceHeader } from "../workspace-header";
import { Icon } from "../ui-icon";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import focusStyles from "./focus.module.css";
import planner from "../planner.module.css";
import { MatrixClock } from "../today/matrix-clock";

type FocusSession = {
  id: string;
  taskId: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  targetMinutes?: number | null;
  pausedAt?: string | null;
  pausedMs?: string;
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
  const router = useRouter();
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
  const [pauseUntil, setPauseUntil] = useState<number>();
  const [breakEnd, setBreakEnd] = useState<number>();
  const active = sessions.find(({ endedAt }) => endedAt === null);

  useEffect(() => {
    if (!active?.pausedAt) {
      setBreakEnd(undefined);
      return;
    }
    try {
      const end = Number(
        localStorage.getItem(
          "almostflow.break." + active.id + "." + active.pausedAt,
        ),
      );
      setBreakEnd(end || undefined);
    } catch {}
  }, [active?.id, active?.pausedAt]);
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    void session()
      .then(async (account) => {
        if (!current) return;
        setSignedIn(!!account);
        if (!account) return;
        setOwner(account.id);
        setTimezone(account.timezone ?? "UTC");
        const [focus, taskList] = await Promise.all([
          readFocus(account.id),
          readAll<Task>("/tasks", account.id, controller.signal).catch(
            () => [],
          ),
        ]);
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
      controller.abort();
    };
  }, [attempt]);

  useEffect(() => {
    if (!active) return;
    const tick = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [active]);

  async function mutate(path: string, body?: object, method = "POST") {
    if (!owner || busy) return;
    setNotice("");
    setBusy(true);
    try {
      if ((await session())?.id !== owner) {
        setSignedIn(false);
        return;
      }
      const response = await api(path, {
        method,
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
      return data;
    } catch {
      setNotice("Couldn’t update your timer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = draft ?? crypto.randomUUID();
    const fields = new FormData(event.currentTarget);
    const taskId = fields.get("task") || null;
    setDraft(id);
    void mutate("/focus-sessions", {
      id,
      taskId,
      targetMinutes: Number(fields.get("duration")),
    });
  }

  const recent = sessions.filter(({ endedAt }) => endedAt !== null);
  const elapsed = active
    ? Math.max(
        0,
        Math.floor(
          ((active.pausedAt ? Date.parse(active.pausedAt) : clock) -
            Date.parse(active.startedAt) -
            Number(active.pausedMs ?? 0)) /
            1000,
        ),
      )
    : 0;
  const activeTask = tasks.find(({ id }) => active?.taskId === id);
  const timestamp = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });

  if (active && signedIn) {
    const target = active.targetMinutes ?? 25;
    const remaining = Math.max(0, target * 60 - elapsed);
    const displayTime =
      String(Math.floor(remaining / 60)).padStart(2, "0") +
      ":" +
      String(remaining % 60).padStart(2, "0");
    return (
      <main className={planner.shell} data-focus-active="true">
        <WorkspaceHeader quiet>
          <button
            type="button"
            className={planner.quiet}
            disabled={busy}
            onClick={() =>
              void mutate("/focus-sessions/" + active.id + "/stop")
            }
          >
            End session
          </button>
        </WorkspaceHeader>
        <div
          className={focusStyles.active}
          id="workspace-content"
          tabIndex={-1}
        >
          <h1>Focus mode</h1>
          <h2>{activeTask?.title ?? "Focus session"}</h2>
          <div role="timer" aria-label="Focus time remaining">
            {displayTime.length === 5 ? (
              <MatrixClock value={displayTime} className={focusStyles.matrix} />
            ) : (
              <span className={focusStyles.elapsed}>{displayTime}</span>
            )}
          </div>
          <p>of {target} min</p>
          <progress
            aria-label="Time remaining"
            max={target * 60}
            value={remaining}
          />
          <button
            type="button"
            className={planner.coral}
            disabled={busy || !remaining}
            onClick={() => {
              setPauseUntil(undefined);
              setBreakEnd(undefined);
              void mutate(
                "/focus-sessions/" + active.id + "/pause",
                { paused: !active.pausedAt },
                "PUT",
              );
            }}
          >
            {active.pausedAt ? "Resume" : "Pause"}
          </button>
          {activeTask?.status === "OPEN" && owner && (
            <button
              className={planner.quiet}
              type="button"
              disabled={busy}
              onClick={async () => {
                const ended = await mutate(
                  "/focus-sessions/" + active.id + "/stop",
                );
                if (!ended?.endedAt) return;
                try {
                  await plannerRequest(
                    owner,
                    "/tasks/" + activeTask.id + "/complete",
                    { method: "POST" },
                  );
                  router.replace("/today");
                } catch {
                  setNotice(
                    "Session ended. The task couldn’t be marked complete. Check it in Tasks.",
                  );
                }
              }}
            >
              Complete task and end session
            </button>
          )}
          {remaining > 0 &&
            (!active.pausedAt ? (
              <div className={planner.inline}>
                {!pauseUntil ? (
                  <button
                    className={planner.quiet}
                    onClick={() => setPauseUntil(Date.now() + 5000)}
                  >
                    Feeling distracted?
                  </button>
                ) : (
                  <>
                    {clock < pauseUntil ? (
                      <span>
                        Take a breath. {Math.ceil((pauseUntil - clock) / 1000)}s
                      </span>
                    ) : (
                      [5, 10, 15].map((minutes) => (
                        <button
                          key={minutes}
                          className={planner.quiet}
                          disabled={busy}
                          onClick={async () => {
                            const saved = await mutate(
                              "/focus-sessions/" + active.id + "/pause",
                              { paused: true },
                              "PUT",
                            );
                            if (saved?.pausedAt) {
                              setPauseUntil(undefined);
                              const end =
                                Date.parse(saved.pausedAt) + minutes * 60000;
                              setBreakEnd(end);
                              try {
                                localStorage.setItem(
                                  "almostflow.break." +
                                    saved.id +
                                    "." +
                                    saved.pausedAt,
                                  String(end),
                                );
                              } catch {}
                            }
                          }}
                        >
                          {minutes} min break
                        </button>
                      ))
                    )}
                    <button
                      className={planner.quiet}
                      onClick={() => setPauseUntil(undefined)}
                    >
                      Keep working
                    </button>
                  </>
                )}
              </div>
            ) : (
              breakEnd && (
                <p>
                  {breakEnd > clock
                    ? "Return in " +
                      duration(Math.ceil((breakEnd - clock) / 1000))
                    : "Break over. Resume when ready."}
                </p>
              )
            ))}
          <p role="status">
            {notice ||
              (!remaining
                ? "Time complete"
                : active.pausedAt
                  ? "Session paused"
                  : "Session in progress")}
          </p>
        </div>
      </main>
    );
  }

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
              <form className={styles.form} onSubmit={start}>
                <label htmlFor="focus-duration">Duration</label>
                <select
                  id="focus-duration"
                  name="duration"
                  defaultValue={25}
                  onChange={() => setDraft(undefined)}
                >
                  {[15, 25, 45, 60].map((value) => (
                    <option value={value} key={value}>
                      {value} min
                    </option>
                  ))}
                </select>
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
