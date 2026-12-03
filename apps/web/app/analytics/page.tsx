"use client";

import type {
  AnalyticsMetrics,
  AnalyticsPeriod,
  AnalyticsReport,
} from "@almostflow/contracts/analytics";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, session } from "../identity-api";
import workspace from "../tasks/workspace.module.css";
import styles from "./analytics.module.css";

const metrics = [
  ["tasksCompleted", "Tasks completed"],
  ["habitCheckIns", "Habit check-ins"],
  ["focusSeconds", "Focus time"],
  ["approvedPlans", "Plans approved"],
  ["goalsCompleted", "Goals completed"],
  ["milestonesCompleted", "Milestones completed"],
] as const satisfies readonly (readonly [keyof AnalyticsMetrics, string])[];

type View =
  | { status: "loading" | "signedOut" | "error" }
  | {
      status: "ready";
      owner: string;
      selectedDay: string;
      report: AnalyticsReport;
    };

function displayValue(key: keyof AnalyticsMetrics, value: number) {
  if (key !== "focusSeconds") return value.toLocaleString();
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const seconds = value % 60;
  return (
    [
      hours ? hours + " h" : "",
      minutes ? minutes + " min" : "",
      seconds ? seconds + " s" : "",
    ]
      .filter(Boolean)
      .join(" ") || "0 s"
  );
}

const dayFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});
const formatDay = (day: string) =>
  dayFormatter.format(new Date(day + "T00:00:00Z"));

function Totals({ report }: { report: AnalyticsReport }) {
  return (
    <>
      <section className={workspace.card} aria-labelledby="analytics-totals">
        <h2 id="analytics-totals">Totals</h2>
        <p className={workspace.muted}>
          <time dateTime={report.fromDay}>{formatDay(report.fromDay)}</time>
          {report.fromDay !== report.toDay && (
            <>
              {" – "}
              <time dateTime={report.toDay}>{formatDay(report.toDay)}</time>
            </>
          )}
          {" · "}
          {report.timezone}
        </p>
        <dl className={styles.metrics}>
          {metrics.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{displayValue(key, report.totals[key])}</dd>
            </div>
          ))}
        </dl>
        {report.rebuiltAt && (
          <p className={workspace.muted}>
            Oldest snapshot rebuild{" "}
            <time dateTime={report.rebuiltAt}>
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: report.timezone,
              }).format(new Date(report.rebuiltAt))}
            </time>
          </p>
        )}
      </section>
      {report.days.length > 1 && (
        <div
          className={styles.tableRegion}
          tabIndex={0}
          role="region"
          aria-label="Daily breakdown"
        >
          <table className={styles.table}>
            <caption>Daily breakdown</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                {metrics.map(([key, label]) => (
                  <th key={key} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.days.map((entry) => (
                <tr key={entry.day}>
                  <th scope="row">
                    <time dateTime={entry.day}>{formatDay(entry.day)}</time>
                  </th>
                  {metrics.map(([key]) => (
                    <td key={key}>{displayValue(key, entry[key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Analytics() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [period, setPeriod] = useState<AnalyticsPeriod>("daily");
  const [day, setDay] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [rebuilding, setRebuilding] = useState(false);
  const [notice, setNotice] = useState("");
  const [rebuildError, setRebuildError] = useState(false);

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
        const query = day ? "?" + new URLSearchParams({ day }) : "";
        const response = await api("/analytics/" + period + query, {
          signal,
          headers: { "X-Almostflow-Account": account.id },
        });
        if (signal.aborted) return;
        if (response.status === 401) {
          setView({ status: "signedOut" });
          return;
        }
        if (!response.ok) throw new Error("Cannot read analytics");
        const { data }: { data: AnalyticsReport } = await response.json();
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            selectedDay: day || data.fromDay,
            report: data,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [day, period, attempt]);

  function setFilters(nextPeriod: AnalyticsPeriod, nextDay: string) {
    if (
      view.status !== "ready" ||
      (nextPeriod === period && nextDay === view.selectedDay)
    )
      return;
    setPeriod(nextPeriod);
    setDay(nextDay);
    setNotice("");
    setRebuildError(false);
    setView({ status: "loading" });
  }

  async function rebuild() {
    if (view.status !== "ready" || rebuilding) return;
    const { owner, selectedDay } = view;
    setRebuilding(true);
    setNotice("");
    setRebuildError(false);
    try {
      const response = await api("/analytics/rebuild", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Almostflow-Account": owner,
        },
        body: JSON.stringify({ period, day: selectedDay }),
      });
      if (response.status === 401) {
        setView({ status: "signedOut" });
        return;
      }
      if (response.status === 409) {
        setView({ status: "loading" });
        setAttempt((current) => current + 1);
        return;
      }
      if (!response.ok) throw new Error("Cannot rebuild analytics");
      const { data }: { data: AnalyticsReport } = await response.json();
      setView({ status: "ready", owner, selectedDay, report: data });
      setNotice("Report rebuilt.");
    } catch {
      setRebuildError(true);
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <main className={workspace.shell}>
      <header className={workspace.header}>
        <Link href="/" className={workspace.wordmark}>
          almostflow.
        </Link>
        <nav className={workspace.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/goals">Goals</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <div className={workspace.content}>
        <h1>Analytics</h1>
        {view.status === "loading" && <p role="status">Loading analytics…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to view analytics.
          </p>
        )}
        {view.status === "error" && (
          <div className={workspace.notice}>
            <p role="alert">Couldn’t load analytics.</p>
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
        {view.status === "ready" && (
          <>
            <div className={styles.filters}>
              <div>
                <label htmlFor="analytics-period">Report period</label>
                <select
                  id="analytics-period"
                  value={period}
                  disabled={rebuilding}
                  onChange={(event) =>
                    setFilters(
                      event.target.value as AnalyticsPeriod,
                      view.selectedDay,
                    )
                  }
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <div>
                <label htmlFor="analytics-day">Date</label>
                <input
                  id="analytics-day"
                  type="date"
                  value={view.selectedDay}
                  disabled={rebuilding}
                  onChange={(event) => {
                    if (event.target.value)
                      setFilters(period, event.target.value);
                  }}
                />
              </div>
              <button
                type="button"
                disabled={rebuilding}
                onClick={() => void rebuild()}
              >
                {rebuilding ? "Rebuilding…" : "Rebuild report"}
              </button>
            </div>
            {notice && <p role="status">{notice}</p>}
            {rebuildError && (
              <p role="alert" className={workspace.notice}>
                Couldn’t rebuild the report. Try again.
              </p>
            )}
            <Totals report={view.report} />
          </>
        )}
      </div>
    </main>
  );
}
