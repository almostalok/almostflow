"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WaterDayRecord } from "@almostflow/contracts/health";
import { calendarDateTime } from "@almostflow/contracts/planner";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import styles from "../planner.module.css";

type Reminders = {
  enabled: boolean;
  times: string[];
  quietFrom: string;
  quietTo: string;
  target: number;
};
const defaults: Reminders = {
  enabled: false,
  times: ["08:00", "11:00", "15:00"],
  quietFrom: "22:00",
  quietTo: "07:00",
  target: 2000,
};
const timeFormat = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const liters = (ml: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(
    ml / 1000,
  );

function quiet(time: string, settings: Reminders) {
  const { quietFrom: from, quietTo: to } = settings;
  return from > to ? time >= from || time < to : time >= from && time < to;
}

export function useWater(
  owner: string | undefined,
  day: string | undefined,
  timezone: string,
) {
  const key = owner ? "almostflow.water." + owner : "";
  const [loaded, setLoaded] = useState<{
    owner: string;
    data: WaterDayRecord;
  }>();
  const [settings, setSettings] = useState<Reminders>(defaults);
  const [clock, setClock] = useState<number>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const draft = useRef<{
    owner: string;
    milliliters: number;
    id: string;
    loggedAt: string;
  }>(undefined);
  const data =
    loaded?.owner === owner && loaded?.data.day === day
      ? loaded?.data
      : undefined;

  useEffect(() => {
    if (!key) return;
    function sync() {
      try {
        const cached = localStorage.getItem(key);
        setSettings(cached ? { ...defaults, ...JSON.parse(cached) } : defaults);
      } catch {
        setSettings(defaults);
      }
    }
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  useEffect(() => {
    if (!owner || !day) return;
    const controller = new AbortController();
    void plannerRequest<WaterDayRecord>(owner, "/health/water?day=" + day, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setLoaded({ owner, data });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice("Couldn’t load the water log.");
      });
    return () => controller.abort();
  }, [owner, day, attempt]);
  useEffect(() => {
    if (!owner) return;
    const tick = () => setClock(Date.now());
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [owner]);
  const local =
    clock !== undefined
      ? calendarDateTime(new Date(clock), timezone)
      : undefined;
  useEffect(() => {
    if (
      !key ||
      !local ||
      !settings.enabled ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    const time = local.slice(11);
    if (!settings.times.includes(time) || quiet(time, settings)) return;
    const stamp = key + ".last";
    try {
      if (localStorage.getItem(stamp) === local) return;
      localStorage.setItem(stamp, local);
      new Notification("Time for water", {
        body: "Open Almostflow to log a glass.",
        tag: stamp,
      });
    } catch {}
  }, [key, local, settings]);

  async function log(milliliters: number) {
    if (!owner || !day || busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (
        draft.current?.owner !== owner ||
        draft.current.milliliters !== milliliters
      )
        draft.current = {
          owner,
          milliliters,
          id: crypto.randomUUID(),
          loggedAt: new Date().toISOString(),
        };
      const { id, loggedAt } = draft.current;
      await plannerRequest(owner, "/health/water", {
        method: "POST",
        body: { id, milliliters, loggedAt },
      });
      draft.current = undefined;
      setAttempt((value) => value + 1);
      setNotice("Water logged.");
    } catch {
      setNotice("Couldn’t log water. Try again.");
    } finally {
      setBusy(false);
    }
  }
  function save(value: Reminders) {
    try {
      if (!key) return;
      localStorage.setItem(key, JSON.stringify(value));
      setSettings(value);
      setNotice("Water settings saved.");
    } catch {
      setNotice("Couldn’t save water settings on this device.");
    }
  }
  const next = settings.enabled
    ? settings.times.find(
        (time) => time >= (local?.slice(11) ?? "") && !quiet(time, settings),
      )
    : undefined;
  return { data, settings, busy, notice, next, save, log, inform: setNotice };
}

type WaterState = ReturnType<typeof useWater>;
export function WaterStrip({
  water,
  onOpen,
}: {
  water: WaterState;
  onOpen: () => void;
}) {
  return (
    <section
      className={styles.utilityCard + " " + styles.waterStrip}
      aria-label="Water"
    >
      <Icon name="drop" size={32} />
      <div className={styles.waterProgress}>
        <div>
          <h2>Water</h2>
          <span>
            {water.data ? liters(water.data.totalMilliliters) : "–"} /{" "}
            {liters(water.settings.target)} L
          </span>
        </div>
        <progress
          aria-label="Water logged"
          value={Math.min(
            water.data?.totalMilliliters ?? 0,
            water.settings.target,
          )}
          max={water.settings.target}
        />
      </div>
      <div className={styles.reminderLabel}>
        <small>{water.settings.enabled ? "Next reminder" : "Reminders"}</small>
        <span>
          {water.next ?? (water.settings.enabled ? "Tomorrow" : "Off")}
        </span>
      </div>
      <button type="button" className={styles.outlineCoral} onClick={onOpen}>
        Log water
      </button>
    </section>
  );
}

export function WaterDashboard({
  day,
  timezone,
  water,
}: {
  day: string;
  timezone: string;
  water: WaterState;
}) {
  const { data, settings } = water;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(day + "T00:00:00Z"));
  async function reminders() {
    if (settings.enabled) {
      water.save({ ...settings, enabled: false });
      return;
    }
    if (typeof Notification === "undefined") {
      water.inform("Notifications are unavailable in this browser.");
      return;
    }
    try {
      if ((await Notification.requestPermission()) === "granted")
        water.save({ ...settings, enabled: true });
      else water.inform("Allow browser notifications to enable reminders.");
    } catch {
      water.inform("Couldn’t enable notifications in this browser.");
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const times = [
      ...new Set(
        String(fields.get("times"))
          .split(",")
          .map((time) => time.trim())
          .filter(Boolean),
      ),
    ].sort();
    const target = Number(fields.get("target"));
    if (
      !times.length ||
      times.length > 12 ||
      times.some((time) => !timeFormat.test(time))
    ) {
      setError("Enter 1 to 12 times in HH:MM format.");
      return;
    }
    const quietFrom = String(fields.get("quietFrom"));
    const quietTo = String(fields.get("quietTo"));
    water.save({ ...settings, times, target, quietFrom, quietTo });
    setEditing(false);
  }
  return (
    <>
      <p className={styles.muted}>{date}</p>
      <div className={styles.waterDetails}>
        <section className={styles.card}>
          <h3>Today’s intake</h3>
          <p className={styles.waterTotal}>
            <strong>{data ? liters(data.totalMilliliters) : "–"}</strong> /{" "}
            {liters(settings.target)} L
          </p>
          <progress
            aria-label="Water logged"
            value={Math.min(data?.totalMilliliters ?? 0, settings.target)}
            max={settings.target}
          />
          <div className={styles.waterButtons}>
            {[250, 500].map((amount) => (
              <button
                key={amount}
                type="button"
                className={styles.quiet}
                disabled={water.busy}
                onClick={() => void water.log(amount)}
              >
                + {amount} ml
              </button>
            ))}
          </div>
          <h3>Today’s log</h3>
          {data?.items.length ? (
            <ul className={styles.rows}>
              {data.items.map((entry) => (
                <li key={entry.id}>
                  <time dateTime={entry.loggedAt}>
                    {calendarDateTime(new Date(entry.loggedAt), timezone).slice(
                      11,
                    )}
                  </time>{" "}
                  · {entry.milliliters} ml
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>
              {data ? "No water logged yet." : "Loading today’s log…"}
            </p>
          )}
        </section>
        <div>
          <section className={styles.card}>
            <div className={styles.cardHeading}>
              <h3>Reminders</h3>
              <button
                className={styles.quiet}
                type="button"
                role="switch"
                aria-checked={settings.enabled}
                aria-label="Water reminders"
                onClick={() => void reminders()}
              >
                {settings.enabled ? "On" : "Off"}
              </button>
            </div>
            <p className={styles.muted}>
              {water.next
                ? "Next at " + water.next
                : settings.enabled
                  ? "Next reminder tomorrow"
                  : "Enable reminders for this browser."}
            </p>
            <ul className={styles.rows}>
              {settings.times.map((time) => (
                <li key={time}>{time}</li>
              ))}
            </ul>
          </section>
          <section className={styles.card + " " + styles.quietHours}>
            <div className={styles.cardHeading}>
              <div>
                <h3>Quiet hours</h3>
                <p>
                  {settings.quietFrom}–{settings.quietTo}
                </p>
              </div>
              <button
                className={styles.quiet}
                type="button"
                onClick={() => {
                  setError("");
                  setEditing(!editing);
                }}
              >
                {editing ? "Cancel" : "Edit"}
              </button>
            </div>
            {editing && (
              <form className={styles.waterForm} onSubmit={save}>
                <label>
                  Reminder times
                  <input
                    className={styles.field}
                    name="times"
                    defaultValue={settings.times.join(", ")}
                    required
                  />
                </label>
                <label>
                  Quiet hours start
                  <input
                    className={styles.field}
                    type="time"
                    name="quietFrom"
                    defaultValue={settings.quietFrom}
                    required
                  />
                </label>
                <label>
                  Quiet hours end
                  <input
                    className={styles.field}
                    type="time"
                    name="quietTo"
                    defaultValue={settings.quietTo}
                    required
                  />
                </label>
                <label>
                  Daily target (ml)
                  <input
                    className={styles.field}
                    type="number"
                    min={1}
                    max={10000}
                    name="target"
                    defaultValue={settings.target}
                    required
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <button type="submit" className={styles.coral}>
                  Save settings
                </button>
              </form>
            )}
          </section>
        </div>
      </div>
      {water.notice && <p role="status">{water.notice}</p>}
    </>
  );
}
