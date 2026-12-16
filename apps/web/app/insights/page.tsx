"use client";

import { freeMinutes } from "../calendar/free-minutes";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type {
  StudioEntry,
  AnalyticsReport,
  ScreenUsage,
  WeeklyReset,
} from "@almostflow/contracts/analytics";
import { screenUploadSchema } from "@almostflow/contracts/analytics";
import type {
  CalendarDayRecord,
  HabitTimetable,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import {
  calendarDay,
  calendarWeek,
  shiftCalendarDay,
} from "@almostflow/contracts/planner";
import { readAll } from "../execution-pages";
import { session, type Account } from "../identity-api";
import { PlannerDialog } from "../planner-dialog";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import { WorkspaceHeader } from "../workspace-header";
import { workspaceMenuEvent } from "../workspace-dock";
import ui from "../planner.module.css";
import styles from "./insights.module.css";

const dayName = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  timeZone: "UTC",
});
const periodLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
function date(day: string) {
  return new Date(day + "T00:00:00Z");
}
function time(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? hours + "h " + (minutes % 60) + "m" : minutes + "m";
}
function DeviceUsage({
  label,
  entries,
  days,
  week,
}: {
  label: string;
  entries: ScreenUsage[];
  days: string[];
  week: boolean;
}) {
  const minutes = new Map<string, number>();
  const apps = new Map<string, number>();
  for (const entry of entries) {
    minutes.set(
      entry.day,
      (minutes.get(entry.day) ?? 0) +
        entry.apps.reduce((total, app) => total + app.seconds, 0),
    );
    for (const { name, seconds } of entry.apps)
      apps.set(name, (apps.get(name) ?? 0) + seconds);
  }
  const observed = Math.max(1, minutes.size);
  const latest = entries
    .map(({ capturedAt }) => capturedAt)
    .sort()
    .at(-1);
  const totals = [...minutes.values()];
  const max = Math.max(3600, ...totals);
  const average = totals.reduce((total, value) => total + value, 0) / observed;
  const sorted = [...apps].sort((a, b) => b[1] - a[1]);
  return (
    <section className={styles.card} aria-label={label + " usage"}>
      <h2>{label}</h2>
      {!entries.length ? (
        <div className={styles.noData}>
          <Icon name={label === "Phone" ? "calendar" : "chart"} size={28} />
          <p>No {label.toLowerCase()} data for this period.</p>
          <span>Usage appears here after a device report is received.</span>
        </div>
      ) : (
        <>
          <strong className={styles.total}>{time(average)}</strong>
          <p className={ui.muted}>
            {week ? "Daily average" : "Total screen time"}
          </p>
          <div
            className={styles.chart}
            role="img"
            aria-label={days
              .map(
                (day) =>
                  dayName.format(date(day)) +
                  ": " +
                  (minutes.has(day) ? time(minutes.get(day)!) : "no data"),
              )
              .join(", ")}
          >
            {days.map((day) => (
              <div key={day} aria-hidden="true">
                <div>
                  <span
                    style={{
                      height: ((minutes.get(day) ?? 0) / max) * 100 + "%",
                    }}
                  />
                </div>
                <small>{dayName.format(date(day))}</small>
              </div>
            ))}
          </div>
          <ul className={styles.appList}>
            {sorted.map(([app, value]) => (
              <li key={app}>
                <span>{app}</span>
                <strong>{time(value / observed)}</strong>
              </li>
            ))}
          </ul>
          {latest && (
            <p className={ui.muted}>
              Last sync{" "}
              <time dateTime={latest}>
                {new Intl.DateTimeFormat(undefined, {
                  dateStyle: "short",
                  timeStyle: "short",
                }).format(new Date(latest))}
              </time>
            </p>
          )}
        </>
      )}
    </section>
  );
}

function ScreenTime({
  owner,
  days,
  week,
  onSelectDay,
}: {
  owner: string;
  days: string[];
  week: boolean;
  onSelectDay: (day: string) => void;
}) {
  const from = days[0],
    to = days.at(-1)!;
  const [data, setData] = useState<{
    from: string;
    to: string;
    rows: ScreenUsage[];
  }>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [imported, setImported] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [targetEdit, setTargetEdit] = useState(false);
  const [targets, setTargets] = useState<{ laptop: string; phone: string }>({
    laptop: "",
    phone: "",
  });
  const targetKey = "almostflow.usage-targets." + owner;
  useEffect(() => {
    try {
      const value = localStorage.getItem(targetKey);
      if (value) setTargets(JSON.parse(value));
    } catch {}
  }, [targetKey]);
  useEffect(() => {
    const controller = new AbortController();
    setNotice("");
    void plannerRequest<ScreenUsage[]>(
      owner,
      "/insights/screen-time?" + new URLSearchParams({ from, to }),
      { signal: controller.signal },
    )
      .then((rows) => {
        if (!controller.signal.aborted) setData({ from, to, rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice("Couldn’t load screen time.");
      });
    return () => controller.abort();
  }, [owner, from, to, attempt]);
  const rows = data?.from === from && data.to === to ? data.rows : undefined;

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > 512000) {
      setNotice("Select a usage report under 500 KB.");
      return;
    }
    setBusy(true);
    try {
      const data = screenUploadSchema.parse(JSON.parse(await file.text()));
      await plannerRequest(owner, "/insights/screen-time", {
        method: "PUT",
        body: data,
      });
      setImported(
        (data.kind === "PHONE" ? "Phone" : "Laptop") +
          " report imported for " +
          data.day +
          ".",
      );
      if (data.day < from || data.day > to) onSelectDay(data.day);
      setEditing(false);
      setAttempt((value) => value + 1);
    } catch {
      setNotice(
        "Couldn’t import that device report. Check its format and date.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {rows ? (
        <div className={styles.columns}>
          <DeviceUsage
            label="Laptop"
            entries={rows.filter(({ kind }) => kind === "LAPTOP")}
            days={days}
            week={week}
          />
          <DeviceUsage
            label="Phone"
            entries={rows.filter(({ kind }) => kind === "PHONE")}
            days={days}
            week={week}
          />
        </div>
      ) : (
        !notice && <p role="status">Loading screen time…</p>
      )}
      <button
        type="button"
        className={styles.expandRow}
        aria-expanded={targetEdit}
        onClick={() => setTargetEdit(!targetEdit)}
      >
        <Icon name="target" size={23} /> App targets{" "}
        <Icon name="next" size={18} />
      </button>
      {targetEdit && (
        <form
          className={styles.targetForm}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const value = {
              laptop: String(fields.get("laptop")),
              phone: String(fields.get("phone")),
            };
            try {
              localStorage.setItem(targetKey, JSON.stringify(value));
              setTargets(value);
              setNotice("Targets saved.");
            } catch {
              setNotice("Couldn’t save targets on this device.");
            }
          }}
        >
          <label>
            Laptop daily target (min)
            <input
              type="number"
              min={1}
              max={1440}
              className={ui.field}
              name="laptop"
              defaultValue={targets.laptop}
            />
          </label>
          <label>
            Phone daily target (min)
            <input
              type="number"
              min={1}
              max={1440}
              className={ui.field}
              name="phone"
              defaultValue={targets.phone}
            />
          </label>
          <button type="submit" className={ui.coral}>
            Save targets
          </button>
        </form>
      )}
      {rows && (targets.laptop || targets.phone) && (
        <p className={ui.muted}>
          {targets.laptop && "Laptop target " + targets.laptop + " min"}
          {targets.laptop && targets.phone && " · "}
          {targets.phone && "Phone target " + targets.phone + " min"}
        </p>
      )}
      <button
        type="button"
        className={ui.quiet}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setNotice("");
          setImported("");
          setEditing(true);
        }}
      >
        Import device report
      </button>
      {notice && !editing && (
        <p role="status">
          {notice}{" "}
          <button
            type="button"
            className={ui.quiet}
            onClick={() => setAttempt((value) => value + 1)}
          >
            Refresh
          </button>
        </p>
      )}
      {imported && <p role="status">{imported}</p>}
      {editing && (
        <PlannerDialog
          title="Import device report"
          wide={false}
          onClose={() => {
            if (!busy) setEditing(false);
          }}
        >
          <form
            className={styles.targetForm}
            onSubmit={(event) => void upload(event)}
          >
            <p className={ui.muted}>
              Upload one day from a device as JSON. Include deviceId, kind
              (LAPTOP or PHONE), day, capturedAt, and apps with name and
              seconds.
            </p>
            <label>
              Device report
              <input
                type="file"
                name="file"
                required
                accept=".json,application/json"
              />
            </label>
            <button type="submit" className={ui.coral} disabled={busy}>
              Import
            </button>
            {notice && <p role="alert">{notice}</p>}
          </form>
        </PlannerDialog>
      )}
    </>
  );
}

function Reset({ owner, days }: { owner: string; days: string[] }) {
  const monday = days[0];
  const next = shiftCalendarDay(monday, 7);
  const [summary, setSummary] = useState<{
    week: string;
    report: AnalyticsReport;
    scheduled: number;
    posts: number | null;
    missed: number;
    tasks: TaskRecord[];
    free: number;
  }>();
  const [priority, setPriority] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setNotice("");
    void Promise.all([
      plannerRequest<AnalyticsReport>(
        owner,
        "/analytics/weekly?day=" + monday,
        { signal },
      ),
      plannerRequest<WeeklyReset | null>(
        owner,
        "/insights/weekly-reset/" + monday,
        { signal },
      ),
      plannerRequest<CalendarDayRecord>(owner, "/events?day=" + next, {
        signal,
      }),
      plannerRequest<HabitTimetable>(
        owner,
        "/habits/timetable?from=" +
          monday +
          "&to=" +
          shiftCalendarDay(monday, 6),
        { signal },
      ),
      plannerRequest<TodayRecord>(owner, "/home/today", { signal }),
      readAll<TaskRecord>("/tasks", owner, signal),
      plannerRequest<StudioEntry[]>(owner, "/insights/studio", {
        signal,
      }).catch(() => null),
    ])
      .then(([report, saved, calendar, habits, today, tasks, studio]) => {
        if (signal.aborted) return;
        const selected = saved?.taskIds ?? [];
        const scheduled = calendarWeek(monday)
          .filter((day) => day <= today.day)
          .reduce(
            (sum, day) =>
              sum +
              habits.items.filter(
                (habit) =>
                  habit.createdDay <= day &&
                  habit.weekdays.includes(date(day).getUTCDay() || 7),
              ).length,
            0,
          );
        setSummary({
          week: monday,
          report,
          scheduled,
          posts:
            studio
              ?.flatMap(({ payload }) =>
                payload.kind === "idea" ? payload.outputs : [],
              )
              .filter((o) => o.published && days.includes(o.published))
              .length ?? null,
          missed: tasks.filter(
            (task) =>
              task.status === "OPEN" &&
              task.plannedDay &&
              task.plannedDay < today.day &&
              days.includes(task.plannedDay),
          ).length,
          free: freeMinutes(next, calendar.timezone, calendar.items),
          tasks: tasks.filter(
            (task) =>
              task.status === "OPEN" &&
              ((task.plannedDay &&
                task.plannedDay <= shiftCalendarDay(next, -1)) ||
                selected.includes(task.id)),
          ),
        });
        setPriority(saved?.priority ?? "");
        setSelected(selected);
      })
      .catch(() => {
        if (!signal.aborted) setNotice("Couldn’t load the weekly review.");
      });
    return () => controller.abort();
  }, [owner, monday, next, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const taskIds = selected.filter((id) =>
      summary?.tasks.some((task) => task.id === id),
    );
    try {
      await plannerRequest(owner, "/insights/weekly-reset/" + monday, {
        method: "PUT",
        body: { priority, taskIds },
      });
      setNotice("Next week saved.");
    } catch {
      setNotice("Couldn’t save next week. Reload and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!summary || summary.week !== monday)
    return notice ? (
      <p role="alert">
        {notice}{" "}
        <button
          className={ui.quiet}
          type="button"
          onClick={() => setAttempt((value) => value + 1)}
        >
          Retry
        </button>
      </p>
    ) : (
      <p role="status">Loading weekly reset…</p>
    );
  const { totals } = summary.report;
  return (
    <div className={styles.columns}>
      <section className={styles.card}>
        <h2>This week</h2>
        <dl className={styles.metrics}>
          <div>
            <dt>Habits</dt>
            <dd>
              {totals.habitCheckIns} of {summary.scheduled}
            </dd>
          </div>
          <div>
            <dt>Tasks</dt>
            <dd>{totals.tasksCompleted} complete</dd>
          </div>
          <div>
            <dt>Focus</dt>
            <dd>{time(totals.focusSeconds)}</dd>
          </div>
          <div>
            <dt>Posts published</dt>
            <dd>{summary.posts ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Missed planned tasks</dt>
            <dd>{summary.missed}</dd>
          </div>
          <div>
            <dt>Goals</dt>
            <dd>{totals.milestonesCompleted} milestones</dd>
          </div>
        </dl>
        <Link href="/analytics">Open activity history</Link>
      </section>
      <form className={styles.card} onSubmit={(event) => void save(event)}>
        <h2>Plan next week</h2>
        <label className={styles.priority}>
          Priority
          <input
            className={ui.field}
            name="priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
            maxLength={200}
            required
          />
        </label>
        <fieldset className={styles.carry}>
          <legend>Carry forward</legend>
          {summary.tasks.length ? (
            summary.tasks.map((task) => (
              <label key={task.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(task.id)}
                  disabled={
                    selected.length === 50 && !selected.includes(task.id)
                  }
                  onChange={(event) =>
                    setSelected(
                      event.target.checked
                        ? [...selected, task.id]
                        : selected.filter((id) => id !== task.id),
                    )
                  }
                />
                {task.title}
              </label>
            ))
          ) : (
            <p className={ui.muted}>
              No unfinished scheduled tasks for this week.
            </p>
          )}
        </fieldset>
        <div className={styles.capacity}>
          <Icon name="calendar" size={24} />
          <div>
            <strong>Capacity check</strong>
            <p>{summary.free} min free on Monday · 09:00–18:00</p>
          </div>
        </div>
        <button
          type="submit"
          className={ui.coral + " " + styles.save}
          disabled={busy}
        >
          Save next week
        </button>
        {notice && <p role="status">{notice}</p>}
      </form>
    </div>
  );
}

export default function Insights() {
  const [profile, setProfile] = useState<Account | null>();
  const [error, setError] = useState(false);
  const [day, setDay] = useState("");
  const [week, setWeek] = useState(true);
  const [reset, setReset] = useState(false);
  useEffect(() => {
    if (location.hash === "#week") setReset(true);
  }, []);
  useEffect(() => {
    let open = true;
    void session()
      .then((account) => {
        if (!open) return;
        setProfile(account);
        if (account) setDay(calendarDay(new Date(), account.timezone ?? "UTC"));
      })
      .catch(() => {
        if (open) setError(true);
      });
    return () => {
      open = false;
    };
  }, []);
  const days = day ? (week || reset ? calendarWeek(day) : [day]) : [];
  return (
    <main className={ui.shell}>
      <WorkspaceHeader quiet>
        <button
          className={ui.quiet}
          type="button"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            window.dispatchEvent(new Event(workspaceMenuEvent));
          }}
        >
          <Icon name="search" size={17} /> Browse workspace
        </button>
      </WorkspaceHeader>
      <div className={ui.content} id="workspace-content" tabIndex={-1}>
        <div className={styles.tabs} role="group" aria-label="Insights view">
          <button
            type="button"
            aria-pressed={!reset}
            onClick={() => setReset(false)}
          >
            Screen time
          </button>
          <button
            type="button"
            aria-pressed={reset}
            onClick={() => setReset(true)}
          >
            Weekly reset
          </button>
        </div>
        <div className={styles.heading}>
          <h1 className={ui.pageTitle}>
            {reset ? "Weekly reset" : "Screen time"}
          </h1>
          {!!days.length && (
            <div className={ui.inline}>
              <button
                type="button"
                aria-label="Previous period"
                className={ui.iconButton}
                onClick={() =>
                  setDay(shiftCalendarDay(day, week || reset ? -7 : -1))
                }
              >
                <Icon name="previous" size={18} />
              </button>
              <strong>
                {periodLabel.formatRange(date(days[0]), date(days.at(-1)!))}
              </strong>
              <button
                type="button"
                aria-label="Next period"
                className={ui.iconButton}
                onClick={() =>
                  setDay(shiftCalendarDay(day, week || reset ? 7 : 1))
                }
              >
                <Icon name="next" size={18} />
              </button>
              {!reset && (
                <div
                  className={ui.segmented}
                  role="group"
                  aria-label="Report period"
                >
                  <button
                    type="button"
                    aria-pressed={!week}
                    onClick={() => setWeek(false)}
                  >
                    Day
                  </button>
                  <button
                    type="button"
                    aria-pressed={week}
                    onClick={() => setWeek(true)}
                  >
                    Week
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {profile && days.length ? (
          reset ? (
            <Reset key={profile.id} owner={profile.id} days={days} />
          ) : (
            <ScreenTime
              key={profile.id}
              owner={profile.id}
              days={days}
              week={week}
              onSelectDay={setDay}
            />
          )
        ) : profile === null ? (
          <p>
            <Link href="/signin">Sign in</Link> to open Insights.
          </p>
        ) : error ? (
          <p role="alert">Couldn’t load Insights. Refresh to try again.</p>
        ) : (
          <p role="status">Loading Insights…</p>
        )}
      </div>
    </main>
  );
}
