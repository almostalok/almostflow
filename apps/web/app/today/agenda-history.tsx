"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AgendaHistory } from "@almostflow/contracts/execution";
import { monthAt, shiftCalendarDay } from "@almostflow/contracts/planner";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import styles from "../planner.module.css";

export function AgendaHistoryView({
  owner,
  today,
}: {
  owner: string;
  today: string;
}) {
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [day, setDay] = useState(today);
  const [result, setResult] = useState<AgendaHistory>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setError(false);
    void plannerRequest<AgendaHistory>(
      owner,
      "/events/agenda-history?" + new URLSearchParams({ period, day }),
      { signal: controller.signal },
    )
      .then((report) => {
        if (!controller.signal.aborted) setResult(report);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [owner, period, day, attempt]);
  const max = Math.max(
    1,
    ...(result?.days ?? []).map(({ completed }) => completed),
  );
  const date = (value: string) => new Date(value + "T00:00:00Z");
  const label = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const dayName = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    timeZone: "UTC",
  });
  const move = (direction: number) =>
    setDay(
      period === "month"
        ? monthAt(day, direction)
        : shiftCalendarDay(day, direction * 7),
    );
  return (
    <section className={styles.card}>
      <div className={styles.cardHeading}>
        <h3>Agenda completion</h3>
        <div className={styles.segmented} aria-label="Reporting period">
          <button
            type="button"
            aria-pressed={period === "week"}
            onClick={() => setPeriod("week")}
          >
            Week
          </button>
          <button
            type="button"
            aria-pressed={period === "month"}
            onClick={() => setPeriod("month")}
          >
            Month
          </button>
        </div>
      </div>
      <div className={styles.inline}>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => move(-1)}
          aria-label="Previous period"
        >
          <Icon name="previous" size={18} />
        </button>
        <strong>
          {result
            ? label.formatRange(date(result.startDay), date(result.endDay))
            : label.format(date(day))}
        </strong>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => move(1)}
          aria-label="Next period"
        >
          <Icon name="next" size={18} />
        </button>
      </div>
      {result ? (
        <>
          <p role="status">
            {result.days.reduce((count, row) => count + row.completed, 0)}{" "}
            agenda items completed
          </p>
          <div
            className={styles.chart}
            role="list"
            aria-label="Daily completions"
          >
            {result.days.map(({ day, completed }) => (
              <div
                key={day}
                role="listitem"
                aria-label={
                  label.format(date(day)) + ", " + completed + " completed"
                }
                className={styles.bar}
              >
                <span>{completed}</span>
                <i
                  aria-hidden="true"
                  style={{ height: (completed / max) * 78 + "%" }}
                />
                <span>
                  {period === "week"
                    ? dayName.format(date(day))
                    : Number(day.slice(-2))}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : error ? (
        <p role="alert">
          Couldn’t load completions.{" "}
          <button
            className={styles.quiet}
            onClick={() => setAttempt(attempt + 1)}
            type="button"
          >
            Try again
          </button>
        </p>
      ) : (
        <p role="status">Loading completions…</p>
      )}
      <p>
        <Link href="/analytics">Open execution analytics</Link>
      </p>
    </section>
  );
}
