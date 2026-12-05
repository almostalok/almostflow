"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { planDateSchema } from "@almostflow/contracts/execution";
import { calendarDay } from "@almostflow/contracts/planner";
import { session, type Account } from "../identity-api";
import { WorkspaceHeader } from "../workspace-header";
import { CalendarView } from "./calendar-view";
import { GoogleCalendarPanel } from "./google-calendar-panel";
import styles from "../planner.module.css";

export default function Calendar() {
  const [account, setAccount] = useState<Account | null>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError(false);
    void session()
      .then((value) => {
        if (!live) return;
        const day = planDateSchema.safeParse(
          new URLSearchParams(window.location.search).get("day"),
        );
        setSelected(
          day.success
            ? day.data
            : calendarDay(new Date(), value?.timezone ?? "UTC"),
        );
        setAccount(value);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  return (
    <main className={styles.shell}>
      <WorkspaceHeader contentId="calendar-content">
        <Link className={styles.quiet} href="/today">
          Collapse
        </Link>
      </WorkspaceHeader>
      <div id="calendar-content" tabIndex={-1} className={styles.content}>
        <h1 className={styles.pageTitle}>Calendar</h1>
        {error ? (
          <p role="alert">
            Couldn’t open Calendar.{" "}
            <button
              className={styles.quiet}
              type="button"
              onClick={() => setAttempt(attempt + 1)}
            >
              Try again
            </button>
          </p>
        ) : account === null ? (
          <p>
            <Link href="/signin">Sign in</Link> to open Calendar.
          </p>
        ) : account && selected ? (
          <>
            <CalendarView
              owner={account.id}
              timezone={account.timezone ?? "UTC"}
              initialDay={selected}
            />
            <GoogleCalendarPanel
              owner={account.id}
              timezone={account.timezone ?? "UTC"}
            />
          </>
        ) : (
          <p role="status">Loading calendar…</p>
        )}
      </div>
    </main>
  );
}
