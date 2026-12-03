"use client";

import type {
  CalendarDayRecord,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import type { GoalRecord } from "@almostflow/contracts/goals";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { calendarWeek, shiftCalendarDay } from "../calendar/local-time";
import { readAll } from "../execution-pages";
import { api, session } from "../identity-api";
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
type Dashboard = {
  owner: string;
  today: TodayRecord;
  tasks: TaskRecord[] | null;
  goals: GoalRecord[] | null;
  habits: Habit[] | null;
  calendar: CalendarDayRecord | null;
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
            ‹
          </button>
          <button type="button" aria-label="Next month" onClick={() => move(1)}>
            ›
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
              <span key={date} />
            ) : (
              <Link
                key={date}
                href={"/calendar?day=" + date}
                aria-label={date}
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
  const [panel, setPanel] = useState<"customize" | "capture" | "more" | null>(
    null,
  );
  const [kind, setKind] = useState<"Task" | "Note">("Task");
  const [text, setText] = useState("");
  const [captureId, setCaptureId] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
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
        const [tasks, goals, habits, calendar] = await Promise.all([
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
        ]);
        if (signal.aborted) return;
        setConfig(preferences(owner));
        setData({ owner, today, tasks, goals, habits, calendar });
        setStatus("ready");
      } catch {
        if (!signal.aborted) setStatus("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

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

  function togglePanel(next: typeof panel) {
    setPanel((current) => (current === next ? null : next));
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

  async function capture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = text.trim();
    if (!title) return;
    const id = captureId || crypto.randomUUID();
    setCaptureId(id);
    if (
      await action(kind === "Task" ? "/tasks" : "/notes", kind + " saved.", {
        id,
        title,
        ...(kind === "Note" ? { body: "" } : {}),
      })
    ) {
      setPanel(null);
      setText("");
      setCaptureId("");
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
  const clock =
    today && now !== null
      ? new Intl.DateTimeFormat(undefined, {
          hourCycle: "h23",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: today.timezone,
        }).format(now)
      : "–:–";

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
              {task.title}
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
      case "Habit tracker":
        return (
          <>
            <h2>
              <Link href="/habits">Habit tracker</Link>
            </h2>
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
          </>
        );
      case "Quote":
        return <blockquote>Small steps count.</blockquote>;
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
            aria-expanded={panel === "customize"}
            onClick={() => togglePanel("customize")}
          >
            Customize
          </button>
        )}
      </header>
      <main id="today-content" tabIndex={-1}>
        <div className={styles.hero}>
          <div>
            <h1>Today</h1>
            {today && (
              <time dateTime={today.day}>
                {new Intl.DateTimeFormat(undefined, {
                  dateStyle: "full",
                  timeZone: "UTC",
                }).format(new Date(today.day + "T00:00:00Z"))}
              </time>
            )}
          </div>
          <div className={styles.dots} aria-hidden="true" />
          <div className={styles.clock} aria-label={"Local time " + clock}>
            {clock}
          </div>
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
            {panel === "customize" && (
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
                <button type="button" onClick={() => setPanel(null)}>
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
                <p>
                  {next
                    ? `${new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: data.today.timezone }).format(new Date(next.startsAt))} · ${next.title}`
                    : (selected[0]?.title ?? "No upcoming block.")}
                </p>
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
                  ▶ Start focus
                </button>
                <Link href="/focus">Open focus timer</Link>
              </section>
            </div>
            <div className={styles.widgets}>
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
              <section className={styles.card} data-widget="plan">
                <Link
                  className={styles.plan}
                  href={"/plan?day=" + shiftCalendarDay(data.today.day, 1)}
                >
                  Plan tomorrow
                </Link>
              </section>
            </div>
          </>
        )}
      </main>
      <div className={styles.dockArea}>
        {panel === "capture" && data && (
          <form
            className={styles.popup}
            aria-label="Quick capture"
            onSubmit={(event) => void capture(event)}
          >
            <div className={styles.row}>
              {(["Task", "Note"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={kind === item}
                  disabled={busy}
                  onClick={() => {
                    setKind(item);
                    setCaptureId("");
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
            <label htmlFor="capture-text">What’s on your mind?</label>
            <input
              id="capture-text"
              required
              maxLength={kind === "Note" ? 160 : 200}
              value={text}
              disabled={busy}
              onChange={(event) => {
                setText(event.target.value);
                setCaptureId("");
              }}
            />
            <button className={styles.accent} disabled={busy || !text.trim()}>
              Save
            </button>
            {notice && <p role="status">{notice}</p>}
          </form>
        )}
        {panel === "more" && (
          <nav className={styles.popup} aria-label="More workspace pages">
            {Object.entries({
              Account: "/",
              Habits: "/habits",
              Goals: "/goals",
              Analytics: "/analytics",
              Notes: "/notes",
              Copilot: "/copilot",
              Communications: "/communications",
              Workouts: "/workouts",
              Nutrition: "/nutrition",
              "Health logs": "/health",
            }).map(([label, href]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
          </nav>
        )}
        <nav className={styles.dock} aria-label="Workspace">
          <Link aria-current="page" href="/today">
            <span aria-hidden="true">⌂</span>Today
          </Link>
          <Link href="/calendar">
            <span aria-hidden="true">▦</span>Calendar
          </Link>
          <button
            className={styles.add}
            type="button"
            aria-label="Quick capture"
            aria-expanded={panel === "capture"}
            disabled={!data}
            onClick={() => togglePanel("capture")}
          >
            +
          </button>
          <Link href="/tasks">
            <span aria-hidden="true">☑</span>Tasks
          </Link>
          <button
            type="button"
            aria-expanded={panel === "more"}
            onClick={() => togglePanel("more")}
          >
            <span aria-hidden="true">···</span>More
          </button>
        </nav>
      </div>
    </div>
  );
}
