"use client";

import type {
  BodyMeasurementHistory,
  BodyMeasurementKind,
  BodyMeasurementRecord,
} from "@almostflow/contracts/health";
import Link from "next/link";
import { WorkspaceHeader } from "../../workspace-header";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  calendarDateTime,
  calendarDay,
  calendarInstant,
} from "../../calendar/local-time";
import { api, session } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";

const path = "/health/body-measurements";
const names: Record<BodyMeasurementKind, string> = {
  WEIGHT: "Weight",
  WAIST: "Waist",
  BODY_FAT: "Body fat",
};
type Filters = { kind: BodyMeasurementKind; from: string; to: string };
type Ready = {
  status: "ready";
  owner: string;
  timezone: string;
  history: BodyMeasurementHistory;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };

function Measurements({
  view,
  reload,
}: {
  view: Ready;
  reload: (filters: Filters, notice?: string) => void;
}) {
  const { history, owner, timezone } = view;
  const { kind, unit, from, to, items, change } = history;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = useRef<{ key: string; id: string }>(undefined);
  const display = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const present = calendarDateTime(new Date(), timezone);
  const exact = (value: number) =>
    value.toLocaleString(undefined, { maximumFractionDigits: 3 });

  function select(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = {
      kind: fields.get("kind") as BodyMeasurementKind,
      from: String(fields.get("from")),
      to: String(fields.get("to")),
    };
    const span = (Date.parse(next.to) - Date.parse(next.from)) / 86_400_000;
    if (!(span >= 0 && span < 93)) {
      setError(
        "Choose a range of up to 93 dates with the end on or after the start.",
      );
      return;
    }
    reload(next);
  }

  async function write(record: BodyMeasurementRecord | null, input?: object) {
    setBusy(true);
    setError("");
    try {
      const response = await api(record ? path + "/" + record.id : path, {
        method: record ? "DELETE" : "POST",
        headers: {
          "X-Almostflow-Account": owner,
          ...(record
            ? { "If-Match": `"${record.version}"` }
            : { "Content-Type": "application/json" }),
        },
        body: input && JSON.stringify(input),
      });
      if (response.status === 409 || response.status === 404) {
        reload(
          { kind, from, to },
          "This measurement changed. Review the latest records.",
        );
        return;
      }
      if (!response.ok) throw new Error("Measurement could not be saved");
      reload(
        { kind, from, to },
        record ? "Measurement removed." : "Measurement saved.",
      );
    } catch {
      setError("Couldn’t save this change. Check the details and try again.");
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const entered = String(data.get("measuredAt") ?? "");
    const measuredAt = calendarInstant(entered, timezone);
    if (!measuredAt) {
      setError("Choose a valid local measurement time.");
      return;
    }
    const input = { kind, value: Number(data.get("value")), measuredAt };
    const key = JSON.stringify(input);
    if (draft.current?.key !== key)
      draft.current = { key, id: crypto.randomUUID() };
    void write(null, { id: draft.current.id, ...input });
  }

  return (
    <>
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      <div className={styles.grid} aria-busy={busy}>
        <section className={styles.card} aria-labelledby="body-history">
          <h2 id="body-history">Measurement history</h2>
          <form
            className={styles.form}
            onSubmit={select}
            aria-label="Measurement range"
          >
            <label htmlFor="body-kind">Measurement</label>
            <select
              id="body-kind"
              name="kind"
              defaultValue={kind}
              disabled={busy}
            >
              {Object.entries(names).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor="body-from">From</label>
            <input
              id="body-from"
              name="from"
              type="date"
              defaultValue={from}
              required
              disabled={busy}
            />
            <label htmlFor="body-to">To</label>
            <input
              id="body-to"
              name="to"
              type="date"
              defaultValue={to}
              required
              disabled={busy}
            />
            <button type="submit" disabled={busy}>
              Show measurements
            </button>
          </form>
          {change !== null && (
            <p>
              Change from first to latest · {change > 0 ? "+" : ""}
              {exact(change)} {unit}
            </p>
          )}
          {!items.length ? (
            <p>No measurements in this range.</p>
          ) : (
            <ul className={styles.list}>
              {items.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {exact(item.value)} {unit}
                    </strong>{" "}
                    <time dateTime={item.measuredAt}>
                      {display.format(new Date(item.measuredAt))}
                    </time>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={"Remove " + exact(item.value) + " " + unit}
                    onClick={() => {
                      if (window.confirm("Remove this measurement?"))
                        void write(item);
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={styles.card} aria-labelledby="body-add">
          <h2 id="body-add">Log {names[kind].toLowerCase()}</h2>
          <p className={styles.muted} id="body-timezone">
            Times use {timezone}.
          </p>
          <form className={styles.form} onSubmit={add}>
            <label htmlFor="body-value">
              {names[kind]} ({unit})
            </label>
            <input
              id="body-value"
              name="value"
              type="number"
              min="0.001"
              max={kind === "BODY_FAT" ? 100 : 1000}
              step="0.001"
              required
              disabled={busy}
            />
            <label htmlFor="body-measured">Measured at</label>
            <input
              id="body-measured"
              name="measuredAt"
              type="datetime-local"
              defaultValue={present.startsWith(to) ? present : to + "T12:00"}
              aria-describedby="body-timezone"
              required
              disabled={busy}
            />
            <button type="submit" className={styles.primary} disabled={busy}>
              Save measurement
            </button>
          </form>
        </section>
      </div>
    </>
  );
}

export default function BodyMeasurements() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [filters, setFilters] = useState<Filters>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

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
        const timezone = account.timezone ?? "UTC";
        const today = calendarDay(new Date(), timezone);
        const start = new Date(
          Date.parse(today + "T00:00:00Z") - 29 * 86_400_000,
        )
          .toISOString()
          .slice(0, 10);
        const query = new URLSearchParams(
          filters ?? { kind: "WEIGHT", from: start, to: today },
        );
        const response = await api(path + "?" + query, {
          signal,
          headers: { "X-Almostflow-Account": account.id },
        });
        if (!response.ok) throw new Error("Body measurements unavailable");
        const { data }: { data: BodyMeasurementHistory } =
          await response.json();
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            timezone,
            history: data,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [filters, attempt]);

  function reload(next?: Filters, message = "") {
    if (next) setFilters(next);
    setNotice(message);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/health">Health logs</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Body measurements</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && (
          <p role="status">Loading measurements…</p>
        )}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your measurements.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load body measurements.</p>
            <button type="button" onClick={() => reload()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <Measurements view={view} reload={reload} />
        )}
      </div>
    </main>
  );
}
