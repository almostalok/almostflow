"use client";

import type {
  SleepDayRecord,
  WaterDayRecord,
} from "@almostflow/contracts/health";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  calendarDateTime,
  calendarDay,
  calendarInstant,
} from "../calendar/local-time";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type Ready = {
  status: "ready";
  owner: string;
  timezone: string;
  water: WaterDayRecord;
  sleep: SleepDayRecord;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
type Kind = "water" | "sleep";

async function readDay<T>(
  kind: Kind,
  day: string,
  owner: string,
  signal: AbortSignal,
) {
  const response = await api(
    "/health/" + kind + "?" + new URLSearchParams({ day }),
    {
      signal,
      headers: { "X-Almostflow-Account": owner },
    },
  );
  if (!response.ok) throw new Error("Health log unavailable");
  const { data }: { data: T } = await response.json();
  return data;
}

function duration(seconds: number) {
  const units = [
    [Math.floor(seconds / 3600), "h"],
    [Math.floor((seconds % 3600) / 60), "min"],
    [seconds % 60, "s"],
  ] as const;
  return (
    units
      .filter(([amount]) => amount)
      .map(([amount, unit]) => amount + " " + unit)
      .join(" ") || "0 s"
  );
}

function Logs({
  view,
  onChange,
}: {
  view: Ready;
  onChange: (day: string, notice?: string) => void;
}) {
  const { owner, timezone, water, sleep } = view;
  const day = water.day;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = useRef<{ kind: Kind; signature: string; id: string }>(
    undefined,
  );
  const display = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });
  const now = calendarDateTime(new Date(), timezone);
  const priorDay = new Date(Date.parse(day + "T00:00:00Z") - 86_400_000)
    .toISOString()
    .slice(0, 10);

  async function write(
    kind: Kind,
    record: { id: string; version: string } | null,
    resultDay: string,
    body?: object,
  ) {
    setBusy(true);
    setError("");
    try {
      const response = await api(
        "/health/" + kind + (record ? "/" + record.id : ""),
        {
          method: record ? "DELETE" : "POST",
          headers: {
            "X-Almostflow-Account": owner,
            ...(body && { "Content-Type": "application/json" }),
            ...(record && { "If-Match": `"${record.version}"` }),
          },
          body: body && JSON.stringify(body),
        },
      );
      if (response.status === 409 || response.status === 404) {
        onChange(day, "This log changed. Review the latest records.");
        return;
      }
      if (!response.ok) throw new Error("Health change unavailable");
      onChange(
        resultDay,
        record
          ? "Entry removed."
          : kind === "water"
            ? "Water logged."
            : "Sleep logged.",
      );
    } catch {
      setError(
        "Couldn’t save this log change. Check the details and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function save(kind: Kind, resultDay: string, input: object) {
    const signature = JSON.stringify(input);
    if (draft.current?.kind !== kind || draft.current.signature !== signature)
      draft.current = { kind, signature, id: crypto.randomUUID() };
    void write(kind, null, resultDay, { id: draft.current.id, ...input });
  }

  function addWater(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const entered = String(fields.get("loggedAt") ?? "");
    const loggedAt = calendarInstant(entered, timezone);
    if (!loggedAt) {
      setError("Choose a valid local time for the water entry.");
      return;
    }
    save("water", entered.slice(0, 10), {
      milliliters: Number(fields.get("milliliters")),
      loggedAt,
    });
  }

  function addSleep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const start = String(fields.get("startedAt") ?? "");
    const end = String(fields.get("endedAt") ?? "");
    const startedAt = calendarInstant(start, timezone);
    const endedAt = calendarInstant(end, timezone);
    if (!startedAt || !endedAt || startedAt >= endedAt) {
      setError(
        "Choose valid local sleep times. Wake time must follow bedtime.",
      );
      return;
    }
    save("sleep", end.slice(0, 10), { startedAt, endedAt });
  }

  function remove(kind: Kind, record: { id: string; version: string }) {
    if (window.confirm("Remove this entry from the log?"))
      void write(kind, record, day);
  }

  return (
    <>
      <div className={styles.controls}>
        <label htmlFor="health-day">Log date</label>
        <input
          id="health-day"
          type="date"
          value={day}
          disabled={busy}
          onChange={(event) => {
            if (event.target.value && event.target.value !== day)
              onChange(event.target.value);
          }}
        />
        <p id="health-timezone" className={styles.muted}>
          Times use {timezone}.
        </p>
      </div>
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      <div className={styles.grid} aria-busy={busy}>
        <section className={styles.card} aria-labelledby="water-heading">
          <h2 id="water-heading">Hydration</h2>
          <p className={styles.muted}>
            {water.totalMilliliters.toLocaleString()} mL logged
          </p>
          <form className={styles.form} onSubmit={addWater}>
            <label htmlFor="water-volume">Water (mL)</label>
            <input
              id="water-volume"
              name="milliliters"
              type="number"
              min="1"
              max="10000"
              required
              disabled={busy}
            />
            <label htmlFor="water-time">Time</label>
            <input
              id="water-time"
              name="loggedAt"
              type="datetime-local"
              defaultValue={now.startsWith(day) ? now : day + "T12:00"}
              aria-describedby="health-timezone"
              required
              disabled={busy}
            />
            <button type="submit" className={styles.primary} disabled={busy}>
              Log water
            </button>
          </form>
          {water.items.length ? (
            <ul className={styles.list}>
              {water.items.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{item.milliliters.toLocaleString()} mL</strong>{" "}
                    <time dateTime={item.loggedAt}>
                      {display.format(new Date(item.loggedAt))}
                    </time>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => remove("water", item)}
                  >
                    Remove water entry
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No water logged for this date.</p>
          )}
        </section>
        <section className={styles.card} aria-labelledby="sleep-heading">
          <h2 id="sleep-heading">Sleep</h2>
          <p className={styles.muted}>
            {duration(sleep.totalSeconds)} logged by wake date
          </p>
          <form className={styles.form} onSubmit={addSleep}>
            <label htmlFor="sleep-start">Bedtime</label>
            <input
              id="sleep-start"
              name="startedAt"
              type="datetime-local"
              defaultValue={priorDay + "T22:30"}
              aria-describedby="health-timezone"
              required
              disabled={busy}
            />
            <label htmlFor="sleep-end">Wake time</label>
            <input
              id="sleep-end"
              name="endedAt"
              type="datetime-local"
              defaultValue={day + "T07:00"}
              aria-describedby="health-timezone"
              required
              disabled={busy}
            />
            <button type="submit" className={styles.primary} disabled={busy}>
              Log sleep
            </button>
          </form>
          {sleep.items.length ? (
            <ul className={styles.list}>
              {sleep.items.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{duration(item.durationSeconds)}</strong>
                    <div>
                      <time dateTime={item.startedAt}>
                        {display.format(new Date(item.startedAt))}
                      </time>
                      {" – "}
                      <time dateTime={item.endedAt}>
                        {display.format(new Date(item.endedAt))}
                      </time>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => remove("sleep", item)}
                  >
                    Remove sleep entry
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No sleep logged for this date.</p>
          )}
        </section>
      </div>
    </>
  );
}

export default function Health() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [day, setDay] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const timezone = account.timezone ?? "UTC";
        const selected = day || calendarDay(new Date(), timezone);
        const [water, sleep] = await Promise.all([
          readDay<WaterDayRecord>("water", selected, account.id, signal),
          readDay<SleepDayRecord>("sleep", selected, account.id, signal),
        ]);
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            timezone,
            water,
            sleep,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [day, attempt]);

  function reload(date = day, message = "") {
    setDay(date);
    setNotice(message);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/workouts">Workouts</Link>
          <Link href="/nutrition">Nutrition</Link>
          <Link href="/health/body">Body measurements</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Health logs</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading health logs…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your health logs.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your health logs.</p>
            <button type="button" onClick={() => reload()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && <Logs view={view} onChange={reload} />}
      </div>
    </main>
  );
}
