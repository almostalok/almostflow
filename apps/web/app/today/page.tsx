"use client";

import type { TodayRecord } from "@almostflow/contracts/execution";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type View =
  | { status: "loading" | "signedOut" | "error" }
  | { status: "ready"; today: TodayRecord };

function TodaySections({ today }: { today: TodayRecord }) {
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(today.day + "T00:00:00Z"));
  const time = new Intl.DateTimeFormat(undefined, {
    timeStyle: "short",
    timeZone: today.timezone,
  });

  return (
    <>
      <p className={styles.muted}>
        <time dateTime={today.day}>{date}</time> · {today.timezone}
      </p>
      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="today-plan">
          <div className={styles.heading}>
            <h2 id="today-plan">Daily plan</h2>
            <Link href={`/plan?day=${today.day}`}>Open plan</Link>
          </div>
          {today.plan ? (
            <>
              <p className={styles.muted}>
                {today.plan.approvedAt ? "Approved" : "Draft"}
              </p>
              {today.plan.items.length ? (
                <ol className={styles.list}>
                  {today.plan.items.map(({ taskId, title, plannedMinutes }) => (
                    <li key={taskId}>
                      <strong>{title}</strong>
                      <span>{plannedMinutes} min</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>Your plan has no tasks yet.</p>
              )}
            </>
          ) : (
            <p>You haven’t saved a plan for today.</p>
          )}
        </section>
        <section className={styles.card} aria-labelledby="today-tasks">
          <div className={styles.heading}>
            <h2 id="today-tasks">Tasks due today</h2>
            <Link href="/tasks">Open tasks</Link>
          </div>
          {today.dueTasks.length ? (
            <ul className={styles.list}>
              {today.dueTasks.map(({ id, title, dueAt, status }) => (
                <li key={id}>
                  <strong>{title}</strong>
                  <span className={styles.muted}>
                    {status === "COMPLETED"
                      ? "Completed"
                      : dueAt && (
                          <time dateTime={dueAt}>
                            {time.format(new Date(dueAt))}
                          </time>
                        )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing is due today.</p>
          )}
          {today.hasMoreDueTasks && (
            <p>More tasks are available in your task list.</p>
          )}
        </section>
      </div>
    </>
  );
}

export default function Today() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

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
        const response = await api("/home/today", {
          signal,
          headers: { "X-Almostflow-Account": account.id },
        });
        if (signal.aborted) return;
        if (response.status === 401) {
          setView({ status: "signedOut" });
          return;
        }
        if (!response.ok) throw new Error("Today is unavailable");
        const { data }: { data: TodayRecord } = await response.json();
        if (!signal.aborted) setView({ status: "ready", today: data });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#today-content">
        Skip to content
      </a>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}>
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Workspace">
          <Link href="/calendar">Calendar</Link>
          <Link href="/goals">Goals</Link>
          <Link href="/notes">Notes</Link>
          <Link href="/copilot">Copilot</Link>
          <Link href="/communications">Communications</Link>
          <Link href="/tasks">Tasks</Link>
          <Link href="/analytics">Analytics</Link>
          <Link href="/workouts">Workouts</Link>
          <Link href="/nutrition">Nutrition</Link>
          <Link href="/health">Health logs</Link>
          <Link href="/habits">Habits</Link>
          <Link href="/focus">Focus</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <main id="today-content" tabIndex={-1} className={styles.content}>
        <h1>Today</h1>
        {view.status === "loading" && <p role="status">Loading today…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your workspace.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load today’s workspace.</p>
            <button
              type="button"
              onClick={() => {
                setView({ status: "loading" });
                setAttempt((current) => current + 1);
              }}
            >
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && <TodaySections today={view.today} />}
      </main>
    </div>
  );
}
