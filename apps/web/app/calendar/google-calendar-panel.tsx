"use client";

import { useEffect, useState } from "react";
import { api } from "../identity-api";
import styles from "../tasks/workspace.module.css";

const integration = "/integrations/google-calendar";
const callbackMessages: Record<string, string> = {
  connected: "Google Calendar connected.",
  denied: "Google Calendar access wasn’t granted.",
  failed: "Google Calendar couldn’t connect. Try again.",
  invalid: "This Google Calendar connection attempt is no longer valid.",
};

type Status = { enabled: boolean; connected: boolean; syncedAt: string | null };
type When = { date?: string; dateTime?: string; timeZone?: string };
type ImportedEvent = {
  id: string;
  summary: string | null;
  start: When | null;
  recurrence: string[];
};
type SyncOutcome = "applied" | "stale" | "revoked" | "disconnected";

const syncMessages: Record<SyncOutcome, string> = {
  applied: "Google Calendar synced.",
  stale: "The connection changed during sync. Showing the latest saved data.",
  revoked:
    "Google Calendar access was revoked. Connect again to resume syncing.",
  disconnected: "Google Calendar is disconnected.",
};

class IntegrationError extends Error {
  constructor(readonly status: number) {
    super("Calendar integration request failed");
  }
}

async function request<T>(
  owner: string,
  endpoint = "",
  {
    method = "GET",
    signal,
  }: { method?: "GET" | "POST" | "DELETE"; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await api(integration + endpoint, {
    method,
    signal,
    headers: { "X-Almostflow-Account": owner },
  });
  if (!response.ok) throw new IntegrationError(response.status);
  const { data }: { data: T } = await response.json();
  return data;
}

function callbackNotice() {
  const url = new URL(window.location.href);
  const outcome = url.searchParams.get("google-calendar");
  if (!outcome || !Object.hasOwn(callbackMessages, outcome)) return "";
  url.searchParams.delete("google-calendar");
  window.history.replaceState(window.history.state, "", url);
  return callbackMessages[outcome];
}

function dateLabel(value: When | null, display: Intl.DateTimeFormat) {
  if (value?.date) return `${value.date} · All day`;
  if (!value?.dateTime) return null;
  if (/(?:Z|[+-]\d{2}:\d{2})$/.test(value.dateTime)) {
    const date = new Date(value.dateTime);
    if (Number.isFinite(date.valueOf())) return display.format(date);
  }
  const time = value.dateTime.replace("T", " ");
  return value.timeZone ? `${time} (${value.timeZone})` : time;
}

export function GoogleCalendarPanel({
  owner,
  timezone,
}: {
  owner: string;
  timezone: string;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [events, setEvents] = useState<ImportedEvent[] | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [busy, setBusy] = useState<"connect" | "sync" | "disconnect" | null>(
    null,
  );
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const current = await request<Status>(owner, "", { signal });
        if (signal.aborted || !current.enabled) return;
        setStatus(current);
        setNotice(callbackNotice());
        if (!current.connected || !current.syncedAt) return;
        try {
          const imported = await request<ImportedEvent[]>(owner, "/events", {
            signal,
          });
          if (!signal.aborted) setEvents(imported);
        } catch {
          if (!signal.aborted) setPreviewError(true);
        }
      } catch {
        // When status is unavailable, keep the integration panel hidden.
      }
    })();
    return () => controller.abort();
  }, [owner]);

  async function run(action: "connect" | "sync" | "disconnect") {
    if (!status || busy) return;
    setBusy(action);
    setNotice("");
    setError("");

    try {
      if (action === "connect") {
        const { authorizationUrl } = await request<{
          authorizationUrl: string;
        }>(owner, "/start", { method: "POST" });
        const url = new URL(authorizationUrl);
        if (
          url.origin !== "https://accounts.google.com" ||
          url.pathname !== "/o/oauth2/v2/auth" ||
          url.username ||
          url.password ||
          url.hash
        )
          throw new Error("Unexpected consent destination");
        window.location.assign(url);
        return;
      }

      if (action === "disconnect") {
        const { revocationConfirmed } = await request<{
          revocationConfirmed: boolean;
        }>(owner, "", { method: "DELETE" });
        setStatus({
          enabled: status.enabled,
          connected: false,
          syncedAt: null,
        });
        setEvents(null);
        setPreviewError(false);
        setConfirmDisconnect(false);
        setNotice(
          revocationConfirmed
            ? "Google Calendar disconnected."
            : "Disconnected here. Google didn’t confirm revocation.",
        );
        return;
      }

      const { outcome } = await request<{ outcome: SyncOutcome }>(
        owner,
        "/sync",
        { method: "POST" },
      );
      setNotice(syncMessages[outcome]);
      if (outcome === "revoked" || outcome === "disconnected") {
        setStatus({
          enabled: status.enabled,
          connected: false,
          syncedAt: null,
        });
        setEvents(null);
        setPreviewError(false);
        return;
      }
      const latest = await request<Status>(owner);
      setStatus(latest);
      setPreviewError(false);
      if (latest.connected && latest.syncedAt) {
        try {
          setEvents(await request<ImportedEvent[]>(owner, "/events"));
        } catch {
          setPreviewError(true);
        }
      } else {
        setEvents(null);
      }
    } catch (failure) {
      const code = failure instanceof IntegrationError ? failure.status : null;
      if (code === 429)
        setError("Too many requests. Wait a moment and try again.");
      else if (code === 401)
        setError("Sign in again to manage Google Calendar.");
      else
        setError(
          action === "connect"
            ? "Couldn’t start Google Calendar consent. Try again."
            : action === "disconnect"
              ? "Couldn’t disconnect Google Calendar. Try again."
              : "Couldn’t refresh Google Calendar. Try again.",
        );
    } finally {
      setBusy(null);
    }
  }

  if (!status?.enabled) return null;
  const display = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });
  const previewLimit = 8;

  return (
    <section
      className={styles.card}
      style={{ marginTop: "1rem" }}
      aria-labelledby="google-calendar-heading"
      aria-busy={Boolean(busy)}
    >
      <h2 id="google-calendar-heading">Google Calendar</h2>
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      {status.connected ? (
        <>
          <p className={styles.muted}>
            {status.syncedAt
              ? `Last synced ${display.format(new Date(status.syncedAt))}.`
              : "Connected. Sync to import events."}
          </p>
          {confirmDisconnect ? (
            <div role="group" aria-labelledby="google-calendar-confirm">
              <p id="google-calendar-confirm">
                Disconnect Google Calendar and remove its imported events from
                this workspace?
              </p>
              <div className={styles.controls}>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void run("disconnect")}
                >
                  {busy === "disconnect"
                    ? "Disconnecting…"
                    : "Confirm disconnect"}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => setConfirmDisconnect(false)}
                >
                  Keep connected
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.controls}>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void run("sync")}
              >
                {busy === "sync" ? "Syncing…" : "Sync now"}
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => setConfirmDisconnect(true)}
              >
                Disconnect
              </button>
            </div>
          )}
          {status.syncedAt && (
            <>
              <h3>Imported events</h3>
              {previewError ? (
                <p className={styles.notice} role="alert">
                  Couldn’t load imported events.
                </p>
              ) : events === null ? (
                <p role="status">Loading imported events…</p>
              ) : events.length === 0 ? (
                <p>No imported events.</p>
              ) : (
                <>
                  {events.length > previewLimit && (
                    <p className={styles.muted}>
                      Previewing {previewLimit} of {events.length} available
                      events.
                    </p>
                  )}
                  <ul className={styles.list}>
                    {events.slice(0, previewLimit).map((event) => {
                      const start = dateLabel(event.start, display);
                      return (
                        <li key={event.id}>
                          <span>{event.summary || "Untitled event"}</span>
                          <span className={styles.muted}>
                            {start}
                            {start && event.recurrence.length > 0 && " · "}
                            {event.recurrence.length > 0 && "Recurring"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <p>
            Connect your primary Google Calendar to import events with read-only
            access.
          </p>
          <button
            className={styles.primary}
            type="button"
            disabled={Boolean(busy)}
            onClick={() => void run("connect")}
          >
            {busy === "connect" ? "Opening Google…" : "Connect Google Calendar"}
          </button>
        </>
      )}
    </section>
  );
}
