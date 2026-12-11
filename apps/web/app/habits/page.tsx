"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { calendarDay } from "@almostflow/contracts/planner";
import { session } from "../identity-api";
import { WorkspaceHeader } from "../workspace-header";
import { HabitPlanner } from "./timetable";
import styles from "../planner.module.css";

export default function Habits() {
  const [account, setAccount] = useState<Awaited<ReturnType<typeof session>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void session()
      .then((account) => {
        if (active) setAccount(account);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <Link href="/today">Collapse</Link>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1 className={styles.pageTitle}>Habits</h1>
        {account ? (
          <HabitPlanner
            key={account.id}
            owner={account.id}
            initialDay={calendarDay(new Date(), account.timezone ?? "UTC")}
          />
        ) : failed ? (
          <p role="alert">Couldn’t load habits. Refresh to try again.</p>
        ) : account === null ? (
          <p>
            <Link href="/signin">Sign in</Link> to track your habits.
          </p>
        ) : (
          <p role="status">Loading habits…</p>
        )}
      </div>
    </main>
  );
}
