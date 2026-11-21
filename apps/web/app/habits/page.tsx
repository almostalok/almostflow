"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type Habit = {
  id: string;
  name: string;
  timezone: string;
  today: string;
  checkedToday: boolean;
};
type CheckIn = { day: string; checkedAt: string };

async function fetchHabits(): Promise<Habit[]> {
  const response = await api("/habits");
  if (!response.ok) throw new Error("Habit list failed");
  const result = await response.json();
  return result.data;
}

export default function Habits() {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [history, setHistory] = useState<{ id: string; entries: CheckIn[] }>();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [draftId, setDraftId] = useState<string>();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void session()
      .then(async (account) => {
        if (!active) return;
        setSignedIn(!!account);
        if (account) {
          const result = await fetchHabits();
          if (active) setHabits(result);
        }
      })
      .catch(() => {
        if (active) setNotice("Couldn’t load habits. Try again.");
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      if (!(await session())) {
        setSignedIn(false);
        return;
      }
      await action();
    } catch {
      setNotice("Couldn’t update habits. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    await fetchHabits()
      .then(setHabits)
      .catch(() => {
        setNotice("Change saved. Refresh to see your habits.");
      });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    const id = draftId ?? crypto.randomUUID();
    setDraftId(id);
    void run(async () => {
      const response = await api("/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name }),
      });
      if (!response.ok) throw new Error("Habit not created");
      form.reset();
      setDraftId(undefined);
      await refresh();
    });
  }

  function checkIn(habit: Habit) {
    void run(async () => {
      const response = await api(`/habits/${habit.id}/check-in`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day: habit.today }),
      });
      if (!response.ok) throw new Error("Check-in failed");
      setHistory(undefined);
      await refresh();
    });
  }

  function showHistory(habit: Habit) {
    if (history?.id === habit.id) {
      setHistory(undefined);
      return;
    }
    void run(async () => {
      const response = await api(`/habits/${habit.id}/check-ins`);
      if (!response.ok) throw new Error("History failed");
      const { data } = await response.json();
      setHistory({ id: habit.id, entries: data });
    });
  }

  function archive(habit: Habit) {
    if (!window.confirm(`Archive “${habit.name}”?`)) return;
    void run(async () => {
      const response = await api(`/habits/${habit.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Archive failed");
      if (history?.id === habit.id) setHistory(undefined);
      await refresh();
    });
  }

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}>
          almostflow.
        </Link>
        <Link href="/tasks">Tasks and projects</Link>
      </header>
      <div className={styles.content}>
        <h1>Habits</h1>
        {notice && (
          <p role="alert" className={styles.notice}>
            {notice}{" "}
            <button
              className={styles.textButton}
              type="button"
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
          <p role="status">Loading your habits…</p>
        ) : !signedIn ? (
          <p>
            <Link href="/signin">Sign in</Link> to track daily habits.
          </p>
        ) : (
          <section
            className={styles.card}
            aria-label="Daily habits"
            aria-busy={busy}
          >
            <form className={styles.form} onSubmit={create}>
              <label htmlFor="habit-name">New daily habit</label>
              <input
                id="habit-name"
                name="name"
                maxLength={120}
                onChange={() => setDraftId(undefined)}
                required
              />
              <div className={styles.controls}>
                <button
                  className={styles.primary}
                  type="submit"
                  disabled={busy}
                >
                  Add habit
                </button>
              </div>
            </form>
            {habits.length ? (
              <ul className={styles.list}>
                {habits.map((habit) => (
                  <li key={habit.id}>
                    <div>
                      <strong>{habit.name}</strong>
                      <p className={styles.muted}>
                        {habit.today} · {habit.timezone}
                        {habit.checkedToday ? " · Checked in" : ""}
                      </p>
                    </div>
                    <div className={styles.controls}>
                      <button
                        type="button"
                        disabled={busy || habit.checkedToday}
                        onClick={() => checkIn(habit)}
                      >
                        Check in
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => showHistory(habit)}
                        aria-expanded={history?.id === habit.id}
                      >
                        History
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => archive(habit)}
                      >
                        Archive
                      </button>
                    </div>
                    {history?.id === habit.id && (
                      <div
                        aria-label={`${habit.name} history`}
                        style={{ width: "100%" }}
                      >
                        {history.entries.length ? (
                          <ul>
                            {history.entries.map(({ day }) => (
                              <li key={day}>{day}</li>
                            ))}
                          </ul>
                        ) : (
                          <p>No check-ins yet.</p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>No daily habits yet.</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
