"use client";

import type {
  CalendarDayRecord,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import type { GoalRecord } from "@almostflow/contracts/goals";
import Link from "next/link";
import { useEffect, useState } from "react";
import { calendarWeek, shiftCalendarDay } from "../calendar/local-time";
import { readAll } from "../execution-pages";
import { api, session } from "../identity-api";
import { Icon } from "../ui-icon";
import { captureSavedEvent, type CaptureRecord } from "../workspace-dock";
import { MatrixClock } from "./matrix-clock";
import styles from "./dashboard.module.css";

const widgets = [
  "Calendar",
  "Habit tracker",
  "Quote",
  "Today’s other tasks",
  "Goals",
] as const;
type Widget = (typeof widgets)[number];
type Preference = { order: Widget[]; hidden: Widget[]; priorities: string[] };
type Habit = { id: string; name: string; today: string; history: string[] };
type FocusSession = { id: string; endedAt: string | null };
type Dashboard = {
  owner: string;
  today: TodayRecord;
  tasks: TaskRecord[] | null;
  goals: GoalRecord[] | null;
  habits: Habit[] | null;
  calendar: CalendarDayRecord | null;
  focus: FocusSession[] | null;
};

const defaults: Preference = {
  order: [...widgets],
  hidden: [],
  priorities: [],
};
function preferences(owner: string): Preference {
  try {
    const saved = JSON.parse(
      localStorage.getItem("almostflow.dashboard." + owner) ?? "null",
    );
    const order = Array.isArray(saved?.order)
      ? widgets
          .filter((widget) => saved.order.includes(widget))
          .sort((a, b) => saved.order.indexOf(a) - saved.order.indexOf(b))
      : [];
    return {
      order: [...order, ...widgets.filter((widget) => !order.includes(widget))],
      hidden: widgets.filter(
        (widget) =>
          Array.isArray(saved?.hidden) && saved.hidden.includes(widget),
      ),
      priorities: Array.isArray(saved?.priorities)
        ? saved.priorities
            .filter((id: unknown) => typeof id === "string")
            .slice(0, 3)
        : [],
    };
  } catch {
    return defaults;
  }
}

async function request<T>(
  owner: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await api(path, {
    ...init,
    headers: {
      "X-Almostflow-Account": owner,
      ...(init.body && { "Content-Type": "application/json" }),
    },
  });
  if (!response.ok) throw new Error("Request failed");
  return (await response.json()).data;
}

function Month({ today }: { today: string }) {
  const [month, setMonth] = useState(
    () => new Date(today.slice(0, 7) + "-01T00:00:00Z"),
  );
  const first = month.toISOString().slice(0, 10);
  const start = calendarWeek(first)[0];
  const compactWeek = new Set(
    calendarWeek(today.slice(0, 7) === first.slice(0, 7) ? today : first),
  );
  const label = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  function move(offset: number) {
    const next = new Date(month);
    next.setUTCMonth(next.getUTCMonth() + offset);
    setMonth(next);
  }
  return (
    <>
      <div className={styles.row}>
        <h2>{label.format(month)}</h2>
        <div className={styles.actions}>
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => move(-1)}
          >
            <Icon name="previous" size={17} />
          </button>
          <button type="button" aria-label="Next month" onClick={() => move(1)}>
            <Icon name="next" size={17} />
          </button>
        </div>
      </div>
      <div className={styles.month}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
          <span key={day}>{day}</span>
        ))}
        {Array.from({ length: 42 }, (_, index) =>
          shiftCalendarDay(start, index),
        )
          .filter((date) => date.slice(0, 7) <= first.slice(0, 7))
          .map((date) =>
            date < first ? (
              <span key={date} data-mobile-week={compactWeek.has(date)} />
            ) : (
              <Link
                key={date}
                href={"/calendar?day=" + date}
                data-mobile-week={compactWeek.has(date)}
                aria-label={`${Number(date.slice(-2))} ${label.format(month)}`}
                aria-current={date === today ? "date" : undefined}
              >
                {Number(date.slice(-2))}
              </Link>
            ),
          )}
      </div>
    </>
  );
}

export default function Today() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [status, setStatus] = useState<
    "loading" | "signedOut" | "error" | "ready"
  >("loading");
  const [attempt, setAttempt] = useState(0);
  const [config, setConfig] = useState(defaults);
  const [customize, setCustomize] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setData(null);
          setStatus("signedOut");
          return;
        }
        const owner = account.id;
        const get = <T,>(path: string) => request<T>(owner, path, { signal });
        const today = await get<TodayRecord>("/home/today");
        const [tasks, goals, habits, calendar, focus] = await Promise.all([
          readAll<TaskRecord>("/tasks", owner, signal).catch(() => null),
          readAll<GoalRecord>("/goals", owner, signal).catch(() => null),
          get<Omit<Habit, "history">[]>("/habits")
            .then((entries) =>
              Promise.all(
                entries.slice(0, 4).map(async (habit) => ({
                  ...habit,
                  history: (
                    await get<{ day: string }[]>(
                      `/habits/${habit.id}/check-ins`,
                    )
                  ).map(({ day }) => day),
                })),
              ),
            )
            .catch(() => null),
          get<CalendarDayRecord>("/events?day=" + today.day).catch(() => null),
          get<FocusSession[]>("/focus-sessions").catch(() => null),
        ]);
        if (signal.aborted) return;
        setConfig(preferences(owner));
        setData({ owner, today, tasks, goals, habits, calendar, focus });
        setStatus("ready");
      } catch {
        if (!signal.aborted) setStatus("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const owner = data?.owner;
  useEffect(() => {
    const refresh = (event: Event) => {
      const captured = (event as CustomEvent<CaptureRecord>).detail;
      if (captured.owner === owner && captured.kind === "Task")
        setAttempt((value) => value + 1);
    };
    window.addEventListener(captureSavedEvent, refresh);
    return () => window.removeEventListener(captureSavedEvent, refresh);
  }, [owner]);

  function saveConfig(next: Preference) {
    if (!data) return;
    try {
      localStorage.setItem(
        "almostflow.dashboard." + data.owner,
        JSON.stringify(next),
      );
      setConfig(next);
    } catch {
      setNotice("Couldn’t save dashboard preferences on this device.");
    }
  }

  async function action(path: string, message: string, body?: object) {
    if (!data || busy) return false;
    setBusy(true);
    setNotice("");
    try {
      if ((await session())?.id !== data.owner)
        throw new Error("Session changed");
      await request(data.owner, path, {
        method: "POST",
        body: body && JSON.stringify(body),
      });
      setNotice(message);
      setAttempt((previous) => previous + 1);
      return true;
    } catch {
      setNotice("Couldn’t save the change. Try again or check your session.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const today = data?.today;
  const open = data?.tasks?.filter(({ status }) => status === "OPEN") ?? [];
  const selected = config.priorities.length
    ? config.priorities
        .map((id) => open.find((task) => task.id === id))
        .filter((task) => task !== undefined)
    : [
        ...new Set([
          ...(today?.plan?.items.map(({ taskId }) => taskId) ?? []),
          ...open
            .filter(({ priority }) => priority === "HIGH")
            .map(({ id }) => id),
        ]),
      ]
        .flatMap((id) => open.filter((task) => task.id === id))
        .slice(0, 3);
  const next =
    now === null
      ? undefined
      : data?.calendar?.items.find(({ endsAt }) => Date.parse(endsAt) > now);
  const nextTask = next ? next.taskId : (selected[0]?.id ?? null);
  const activeFocus = data?.focus?.some(({ endedAt }) => !endedAt);
  const clock =
    today && now !== null
      ? new Intl.DateTimeFormat("en-GB", {
          hourCycle: "h23",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: today.timezone,
        }).format(now)
      : "––:––";

  function taskList(tasks: TaskRecord[]) {
    return (
      <ul className={styles.tasks}>
        {tasks.map((task) => (
          <li key={task.id}>
            <label>
              <input
                type="checkbox"
                checked={task.status === "COMPLETED"}
                disabled={busy || task.status === "COMPLETED"}
                onChange={() =>
                  void action(`/tasks/${task.id}/complete`, "Task completed.")
                }
              />
              <span>{task.title}</span>
            </label>
          </li>
        ))}
      </ul>
    );
  }

  function widget(name: Widget) {
    if (!data) return null;
    switch (name) {
      case "Calendar":
        return <Month today={data.today.day} />;
      case "Habit tracker": {
        const dates = new Set(data.habits?.flatMap(({ history }) => history));
        const day = data.today.day;
        const streakStart = dates.has(day) ? day : shiftCalendarDay(day, -1);
        let streak = 0;
        while (dates.has(shiftCalendarDay(streakStart, -streak))) streak++;
        const week = calendarWeek(day).filter((date) => dates.has(date)).length;
        return (
          <>
            <div className={styles.row}>
              <h2>
                <Link href="/habits">Habit tracker</Link>
              </h2>
              {!!data.habits?.length && (
                <div className={styles.streak}>
                  <span>
                    Streak: {streak} {streak === 1 ? "day" : "days"}
                  </span>
                  <span className={styles.streakDots} aria-hidden="true">
                    {calendarWeek(day).map((date) => (
                      <i key={date} data-checked={dates.has(date)} />
                    ))}
                  </span>
                </div>
              )}
            </div>
            {data.habits === null ? (
              <p>Habit history is unavailable.</p>
            ) : !data.habits.length ? (
              <p>No habits yet.</p>
            ) : (
              data.habits.map((habit) => (
                <div key={habit.id} className={styles.habit}>
                  <span>{habit.name}</span>
                  <div className={styles.heatmap}>
                    {Array.from({ length: 14 }, (_, index) => {
                      const date = shiftCalendarDay(habit.today, index - 13);
                      const checked = habit.history.includes(date);
                      return (
                        <span
                          key={date}
                          title={
                            date +
                            (checked ? " · checked in" : " · no check-in")
                          }
                          data-checked={checked}
                        />
                      );
                    })}
                  </div>
                  <span className={styles.sr}>
                    {
                      habit.history.filter(
                        (date) =>
                          date >= shiftCalendarDay(habit.today, -13) &&
                          date <= habit.today,
                      ).length
                    }{" "}
                    of 14 days checked in
                  </span>
                </div>
              ))
            )}
            {!!data.habits?.length && (
              <>
                <div className={styles.weekly}>
                  <span>This week</span>
                  <span>{week} / 7 days</span>
                </div>
                <progress
                  aria-label="Days with a habit check-in this week"
                  value={week}
                  max={7}
                />
              </>
            )}
          </>
        );
      }
      case "Quote":
        return (
          <>
            <div className={styles.quoteDots} aria-hidden="true" />
            <blockquote>Small steps count.</blockquote>
          </>
        );
      case "Today’s other tasks": {
        const tasks = data.today.dueTasks.filter(
          ({ id }) => !selected.some((task) => task.id === id),
        );
        return (
          <>
            <h2>
              <Link href="/tasks">{name}</Link>
            </h2>
            {tasks.length ? taskList(tasks) : <p>Nothing else due today.</p>}
            <Link
              className={`${styles.plan} ${styles.planInTasks}`}
              href={"/plan?day=" + shiftCalendarDay(data.today.day, 1)}
            >
              <Icon name="calendar" size={19} /> Plan tomorrow
            </Link>
          </>
        );
      }
      case "Goals":
        return (
          <>
            <h2>
              <Link href="/goals">Goals</Link>
            </h2>
            {data.goals === null ? (
              <p>Goals are unavailable.</p>
            ) : !data.goals.length ? (
              <p>No goals yet.</p>
            ) : (
              data.goals.slice(0, 3).map((goal) => {
                const percent =
                  goal.status === "COMPLETED"
                    ? 100
                    : goal.milestoneCount
                      ? Math.round(
                          (goal.completedMilestoneCount / goal.milestoneCount) *
                            100,
                        )
                      : 0;
                return (
                  <div className={styles.goal} key={goal.id}>
                    <span>{goal.title}</span>
                    <div>
                      <progress
                        aria-label={goal.title}
                        value={percent}
                        max={100}
                      />{" "}
                      <span>{percent}%</span>
                    </div>
                  </div>
                );
              })
            )}
          </>
        );
    }
  }

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#today-content">
        Skip to Today
      </a>
      <header className={styles.header}>
        <Link href="/">almostflow.</Link>
        {status === "ready" && (
          <button
            type="button"
            aria-expanded={customize}
            onClick={() => setCustomize((value) => !value)}
          >
            <Icon name="customize" /> Customize
          </button>
        )}
      </header>
      <main id="today-content" tabIndex={-1}>
        <div className={styles.hero}>
          <div>
            <h1>Today</h1>
            {today && (
              <time dateTime={today.day}>
                {new Intl.DateTimeFormat("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC",
                }).format(new Date(today.day + "T00:00:00Z"))}
              </time>
            )}
          </div>
          <div className={styles.dots} aria-hidden="true" />
          <MatrixClock value={clock} className={styles.clock} />
        </div>
        {status === "loading" && <p role="status">Loading your dashboard…</p>}
        {status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your dashboard.
          </p>
        )}
        {status === "error" && (
          <p role="alert">
            Couldn’t load Today.{" "}
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </button>
          </p>
        )}
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
        {data && status === "ready" && (
          <>
            {customize && (
              <section className={styles.card} aria-label="Customize dashboard">
                <h2>Customize dashboard</h2>
                {data.tasks === null ? (
                  <p>Task choices are unavailable.</p>
                ) : (
                  <div className={styles.actions}>
                    {[0, 1, 2].map((index) => (
                      <label key={index}>
                        Priority {index + 1}{" "}
                        <select
                          value={config.priorities[index] ?? ""}
                          onChange={(event) => {
                            const ids = Array.from({ length: 3 }, (_, slot) =>
                              slot === index
                                ? event.target.value
                                : (config.priorities[slot] ?? ""),
                            );
                            saveConfig({
                              ...config,
                              priorities: ids.some(Boolean) ? ids : [],
                            });
                          }}
                        >
                          <option value="">None</option>
                          {open
                            .filter(
                              ({ id }) =>
                                !config.priorities.includes(id) ||
                                config.priorities[index] === id,
                            )
                            .map(({ id, title }) => (
                              <option key={id} value={id}>
                                {title}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                  </div>
                )}
                <ul className={styles.tasks}>
                  {config.order.map((name, index) => (
                    <li className={styles.row} key={name}>
                      <label>
                        <input
                          type="checkbox"
                          checked={!config.hidden.includes(name)}
                          onChange={() =>
                            saveConfig({
                              ...config,
                              hidden: config.hidden.includes(name)
                                ? config.hidden.filter((item) => item !== name)
                                : [...config.hidden, name],
                            })
                          }
                        />
                        {name}
                      </label>
                      <button
                        type="button"
                        aria-label={"Move " + name + " earlier"}
                        disabled={!index}
                        onClick={() => {
                          const order = [...config.order];
                          [order[index - 1], order[index]] = [
                            order[index],
                            order[index - 1],
                          ];
                          saveConfig({ ...config, order });
                        }}
                      >
                        ↑
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => setCustomize(false)}>
                  Done
                </button>
              </section>
            )}
            <div className={styles.top}>
              <section className={styles.card}>
                <h2>Top 3 priorities</h2>
                {selected.length ? (
                  taskList(selected)
                ) : (
                  <p>
                    {data.tasks === null
                      ? "Priorities are unavailable."
                      : "Choose priorities in Customize."}
                  </p>
                )}
                {data.today.plan && (
                  <Link href={"/plan?day=" + data.today.day}>
                    Open today’s plan
                  </Link>
                )}
              </section>
              <section className={styles.card}>
                <h2>Next up</h2>
                <p className={styles.upcoming}>
                  <Icon name="calendar" />
                  {next
                    ? `${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: data.today.timezone }).format(new Date(next.startsAt))} · ${next.title}`
                    : (selected[0]?.title ?? "No upcoming block.")}
                </p>
                {activeFocus || data.focus === null ? (
                  <Link className={styles.accent} href="/focus">
                    Open focus timer
                  </Link>
                ) : (
                  <button
                    className={styles.accent}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void action("/focus-sessions", "Focus session started.", {
                        id: crypto.randomUUID(),
                        taskId: nextTask,
                      }).then((ok) => {
                        if (ok) window.location.assign("/focus");
                      });
                    }}
                  >
                    <Icon name="play" size={22} /> Start focus
                  </button>
                )}
              </section>
            </div>
            <div
              className={styles.widgets}
              data-default-layout={
                config.hidden.length === 0 &&
                config.order.every((name, index) => name === widgets[index])
              }
            >
              {config.order
                .filter((name) => !config.hidden.includes(name))
                .map((name) => (
                  <section
                    key={name}
                    aria-label={name}
                    className={styles.card}
                    data-widget={name}
                  >
                    {widget(name)}
                  </section>
                ))}
              <section
                className={styles.card}
                data-widget="plan"
                data-mobile-alternate={
                  !config.hidden.includes("Today’s other tasks")
                }
              >
                <Link
                  className={styles.plan}
                  href={"/plan?day=" + shiftCalendarDay(data.today.day, 1)}
                >
                  <Icon name="calendar" size={19} /> Plan tomorrow
                </Link>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
