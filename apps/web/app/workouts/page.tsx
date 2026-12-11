"use client";

import type { ExecutionPage } from "@almostflow/contracts/execution";
import type { WorkoutSession, WorkoutSet } from "@almostflow/contracts/health";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { Icon } from "../ui-icon";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import workoutStyles from "./workouts.module.css";

const resource = "/workouts/sessions";
type Ready = {
  status: "ready";
  owner: string;
  timezone: string;
  sessions: WorkoutSession[];
  nextCursor: string | null;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
type Change = WorkoutSession | { workoutId: string; set: WorkoutSet };

async function readWorkouts(
  owner: string,
  cursor?: string,
  signal?: AbortSignal,
) {
  const query = cursor ? "?" + new URLSearchParams({ cursor }) : "";
  const response = await api(resource + query, {
    signal,
    headers: { "X-Almostflow-Account": owner },
  });
  if (!response.ok) throw new Error("Workout history unavailable");
  const { data }: { data: ExecutionPage<WorkoutSession> } =
    await response.json();
  return data;
}

async function writeWorkout<T>(
  owner: string,
  path: string,
  input: object,
): Promise<T> {
  const response = await api(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Almostflow-Account": owner,
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error("Workout change unavailable");
  return (await response.json()).data;
}

function WorkoutClock({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  return (
    <span role="timer" aria-label="Elapsed workout time">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function SetList({ sets }: { sets: WorkoutSet[] }) {
  if (!sets.length)
    return <p className={styles.muted}>No exercise sets yet.</p>;
  return (
    <ol className={styles.list}>
      {sets.map(
        ({ id, exerciseName, position, reps, loadKg, durationSeconds }) => (
          <li key={id}>
            <strong>
              {position}. {exerciseName}
            </strong>
            <span className={styles.muted}>
              {[
                reps !== null && reps + " reps",
                loadKg !== null && loadKg + " kg",
                durationSeconds !== null && durationSeconds + " s",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </li>
        ),
      )}
    </ol>
  );
}

function ActiveWorkout({
  workout,
  owner,
  display,
  onSaved,
}: {
  workout: WorkoutSession;
  owner: string;
  display: Intl.DateTimeFormat;
  onSaved: (change: Change, message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setDraft = useRef<{ signature: string; id: string }>(undefined);
  const finishDraft = useRef<string>(undefined);
  const path = resource + "/" + workout.id;

  async function save(operation: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await operation();
    } catch {
      setError("Couldn’t save this workout change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const inputs = new FormData(event.currentTarget);
    const number = (name: string) => {
      const value = inputs.get(name);
      return value ? Number(value) : null;
    };
    const input = {
      exerciseName: String(inputs.get("exerciseName") ?? "").trim(),
      reps: number("reps"),
      loadKg: number("loadKg"),
      durationSeconds: number("durationSeconds"),
    };
    if (
      !input.exerciseName ||
      ![input.reps, input.loadKg, input.durationSeconds].some(
        (value) => value !== null && value > 0,
      )
    ) {
      setError(
        "Enter an exercise and a positive repetition, load, or duration value.",
      );
      return;
    }
    const signature = JSON.stringify(input);
    if (setDraft.current?.signature !== signature)
      setDraft.current = { signature, id: crypto.randomUUID() };
    const id = setDraft.current.id;
    void save(async () => {
      const set = await writeWorkout<WorkoutSet>(owner, path + "/sets", {
        id,
        ...input,
      });
      setDraft.current = undefined;
      onSaved({ workoutId: workout.id, set }, "Exercise set saved.");
    });
  }

  function finish() {
    finishDraft.current ??= new Date(
      Math.max(Date.now(), Date.parse(workout.startedAt) + 1),
    ).toISOString();
    void save(async () => {
      const finished = await writeWorkout<WorkoutSession>(
        owner,
        path + "/finish",
        { endedAt: finishDraft.current },
      );
      onSaved(finished, "Workout finished.");
    });
  }

  const prefix = workout.id + "-";
  return (
    <section className={styles.card} aria-labelledby={prefix + "title"}>
      <div className={styles.heading}>
        <h2 id={prefix + "title"}>{workout.title}</h2>
        <button type="button" disabled={busy} onClick={finish}>
          Finish workout
        </button>
      </div>
      <div className={workoutStyles.sessionSummary}>
        <div>
          <Icon name="timer" size={17} />
          <div>
            <small>Elapsed</small>
            <WorkoutClock startedAt={workout.startedAt} />
          </div>
        </div>
        <div>
          <Icon name="activity" size={17} />
          <div>
            <small>Sets logged</small>
            <strong>{workout.sets.length}</strong>
          </div>
        </div>
        <time dateTime={workout.startedAt}>
          {display.format(new Date(workout.startedAt))}
        </time>
      </div>
      <SetList sets={workout.sets} />
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      <form
        className={styles.form}
        aria-label="Add an exercise set"
        onSubmit={add}
      >
        <label htmlFor={prefix + "exercise"}>Exercise</label>
        <input
          id={prefix + "exercise"}
          name="exerciseName"
          required
          maxLength={120}
          disabled={busy}
        />
        <div className={workoutStyles.setFields}>
          <label>
            Reps
            <input
              name="reps"
              type="number"
              inputMode="numeric"
              min="1"
              max="1000"
              disabled={busy}
            />
          </label>
          <label>
            Load (kg)
            <input
              name="loadKg"
              type="number"
              inputMode="decimal"
              min="0"
              max="10000"
              step="0.001"
              disabled={busy}
            />
          </label>
          <label>
            Duration (s)
            <input
              name="durationSeconds"
              type="number"
              inputMode="numeric"
              min="1"
              max="86400"
              disabled={busy}
            />
          </label>
        </div>
        <button type="submit" className={styles.primary} disabled={busy}>
          Add set
        </button>
      </form>
    </section>
  );
}

function WorkoutWorkspace({
  view,
  onSaved,
  onLoadMore,
}: {
  view: Ready;
  onSaved: (change: Change, message: string) => void;
  onLoadMore: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = useRef<{ id: string; title: string; startedAt: string }>(
    undefined,
  );
  const display = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: view.timezone,
  });

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") ?? "").trim();
    if (!title) {
      setError("Enter a workout title.");
      return;
    }
    if (draft.current?.title !== title)
      draft.current = {
        id: crypto.randomUUID(),
        title,
        startedAt: new Date().toISOString(),
      };
    setBusy(true);
    setError("");
    try {
      const created = await writeWorkout<WorkoutSession>(
        view.owner,
        resource,
        draft.current,
      );
      draft.current = undefined;
      form.reset();
      onSaved(created, "Workout started.");
    } catch {
      setError("Couldn’t start the workout. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const active = view.sessions.filter(({ status }) => status === "IN_PROGRESS");
  const history = view.sessions.filter(({ status }) => status === "COMPLETED");
  return (
    <div className={styles.grid}>
      <div className={workoutStyles.stack}>
        {active.map((workout) => (
          <ActiveWorkout
            key={workout.id}
            workout={workout}
            owner={view.owner}
            display={display}
            onSaved={onSaved}
          />
        ))}
        <section className={styles.card} aria-labelledby="start-workout">
          <h2 id="start-workout">Start a workout</h2>
          {error && (
            <p role="alert" className={styles.notice}>
              {error}
            </p>
          )}
          <form className={styles.form} onSubmit={start}>
            <label htmlFor="workout-title">Workout title</label>
            <input
              id="workout-title"
              name="title"
              required
              maxLength={120}
              disabled={busy}
            />
            <button type="submit" className={styles.primary} disabled={busy}>
              Start workout
            </button>
          </form>
        </section>
      </div>
      <section className={styles.card} aria-labelledby="workout-history">
        <h2 id="workout-history">Workout history</h2>
        {history.length ? (
          <ul className={styles.list}>
            {history.map((workout) => (
              <li key={workout.id}>
                <details>
                  <summary>
                    {workout.title} ·{" "}
                    {display.format(new Date(workout.startedAt))}
                  </summary>
                  <SetList sets={workout.sets} />
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p>No finished workouts to show.</p>
        )}
        {view.nextCursor && (
          <button type="button" onClick={onLoadMore}>
            Load older sessions
          </button>
        )}
      </section>
    </div>
  );
}

export default function Workouts() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState(false);
  const loadingMore = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void (async () => {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const data = await readWorkouts(account.id, undefined, signal);
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            timezone: account.timezone ?? "UTC",
            sessions: data.items,
            nextCursor: data.nextCursor,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [attempt]);

  function refresh(message = "") {
    setNotice(message);
    setLoadError(false);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  function applyChange(owner: string, change: Change, message: string) {
    setView((current) => {
      if (current.status !== "ready" || current.owner !== owner) return current;
      if ("set" in change) {
        return {
          ...current,
          sessions: current.sessions.map((record) =>
            record.id !== change.workoutId ||
            record.sets.some(({ id }) => id === change.set.id)
              ? record
              : {
                  ...record,
                  sets: [...record.sets, change.set].sort(
                    (a, b) => a.position - b.position,
                  ),
                },
          ),
        };
      }
      return {
        ...current,
        sessions: current.sessions.some(({ id }) => id === change.id)
          ? current.sessions.map((record) =>
              record.id === change.id ? change : record,
            )
          : [change, ...current.sessions],
      };
    });
    setNotice(message);
  }

  async function loadMore() {
    if (view.status !== "ready" || !view.nextCursor || loadingMore.current)
      return;
    loadingMore.current = true;
    setLoadError(false);
    try {
      const data = await readWorkouts(view.owner, view.nextCursor);
      setView((current) => {
        if (
          current.status !== "ready" ||
          current.owner !== view.owner ||
          current.nextCursor !== view.nextCursor
        )
          return current;
        const additions = data.items.filter(
          (item) => !current.sessions.some(({ id }) => id === item.id),
        );
        return {
          ...current,
          sessions: [...current.sessions, ...additions],
          nextCursor: data.nextCursor,
        };
      });
    } catch {
      setLoadError(true);
    } finally {
      loadingMore.current = false;
    }
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/analytics">Analytics</Link>
          <Link href="/nutrition">Nutrition</Link>
          <Link href="/health">Health logs</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Workouts</h1>
        {notice && <p role="status">{notice}</p>}
        {loadError && (
          <p role="alert" className={styles.notice}>
            Couldn’t load older workouts. Try again.
          </p>
        )}
        {view.status === "loading" && <p role="status">Loading workouts…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to log a workout.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your workouts.</p>
            <button type="button" onClick={() => refresh()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <WorkoutWorkspace
            view={view}
            onSaved={(change, message) =>
              applyChange(view.owner, change, message)
            }
            onLoadMore={() => void loadMore()}
          />
        )}
      </div>
    </main>
  );
}
