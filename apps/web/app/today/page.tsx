"use client";

import { useEffect, useRef, useState, type MouseEventHandler } from "react";
import Link from "next/link";
import type {
  CalendarDayRecord,
  CalendarRangeRecord,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import {
  calendarDateTime,
  monthAt,
  todayTasks,
} from "@almostflow/contracts/planner";
import { CalendarView } from "../calendar/calendar-view";
import { MonthPicker } from "../calendar/month-picker";
import { session, type Account } from "../identity-api";
import { PlannerDialog } from "../planner-dialog";
import { plannerRequest } from "../planner-client";
import { enqueueTask, queuedTasks, syncTasks } from "../tasks/task-outbox";
import { Icon } from "../ui-icon";
import {
  captureSavedEvent,
  workspaceAccountEvent,
  workspaceMenuEvent,
  type CaptureRecord,
} from "../workspace-dock";
import { Brand } from "../brand";
import { Timeline } from "./timeline";
import { Publishing } from "./publishing";
import s from "./day.module.css";
import common from "../tasks/workspace.module.css";
import { HabitPlanner } from "../habits/timetable";
import { WaterStrip, WaterDashboard, useWater } from "./water";
import { FocusCard } from "./focus-strip";
import { dailyPrompt } from "../studio/motivation";

import { AddTask, TaskPlanner } from "./planner-tasks";
import styles from "../planner.module.css";

type Panel = "Habits" | "Calendar" | "To-do" | "Water" | "Customize Today";
const dateLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

function projectQueue(
  today: TodayRecord,
  pending: Awaited<ReturnType<typeof queuedTasks>>,
) {
  const tasks = [...(today.plannedTasks ?? [])];
  const completed = new Set(
    pending
      .filter((entry) => !entry.body && !entry.blocked)
      .map((entry) => entry.taskId),
  );
  for (const entry of pending) {
    if (
      entry.blocked ||
      entry.body?.plannedDay !== today.day ||
      tasks.some(({ id }) => id === entry.taskId)
    )
      continue;
    const body = entry.body!;
    const timestamp = new Date().toISOString();
    tasks.push({
      id: body.id,
      title: body.title,
      description: null,
      projectId: body.projectId,
      priority: "NORMAL",
      dueAt: null,
      plannedDay: body.plannedDay ?? null,
      estimatedMinutes: null,
      version: "1",
      status: completed.has(body.id) ? "COMPLETED" : "OPEN",
      completedAt: completed.has(body.id) ? timestamp : null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }
  const mark = (task: TaskRecord): TaskRecord =>
    completed.has(task.id) ? { ...task, status: "COMPLETED" } : task;
  return {
    ...today,
    plannedTasks: tasks.map(mark),
    dueTasks: today.dueTasks.map(mark),
  };
}

export default function Today() {
  const [account, setAccount] = useState<Account | null>();
  const [today, setToday] = useState<TodayRecord>();
  const [pick, updatePick] = useState("");
  const [completed, showCompleted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState("");
  const [monthChoice, setMonthChoice] = useState("");
  const [todayAgenda, setTodayAgenda] = useState<CalendarDayRecord>();
  const [agenda, setAgenda] = useState<CalendarDayRecord>();
  const [monthData, setMonthData] = useState<CalendarRangeRecord>();
  const [pending, setPending] = useState<
    Awaited<ReturnType<typeof queuedTasks>>
  >([]);
  const [panel, setPanel] = useState<Panel>();
  const [openUpcoming, setOpenUpcoming] = useState(false);
  const todoOpener = useRef<HTMLButtonElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [accountError, setAccountError] = useState(false);
  const [taskError, setTaskError] = useState(false);
  const [agendaError, setAgendaError] = useState(false);
  const [monthError, setMonthError] = useState(false);
  const [now, setNow] = useState<number>();
  const [quote, setQuote] = useState(true);
  const [pinnedQuote, setPinnedQuote] = useState("");
  const mutations = useRef(new Set<string>());
  const remembered = useRef<string | null>(null);
  const owner = account?.id;
  const day = selected || today?.day || "";
  const month = monthChoice || (day ? monthAt(day) : "");
  const timezone = today?.timezone ?? account?.timezone ?? "UTC";
  const selectionKey =
    owner && today?.day ? "almostflow.priority." + owner + "." + today.day : "";
  useEffect(() => {
    try {
      updatePick(
        selectionKey ? (localStorage.getItem(selectionKey) ?? "") : "",
      );
    } catch {}
  }, [selectionKey]);
  function setPick(id: string) {
    updatePick(id);
    try {
      if (selectionKey) localStorage.setItem(selectionKey, id);
    } catch {}
  }
  const refresh = () => setAttempt((value) => value + 1);

  useEffect(() => {
    let live = true;
    setAccountError(false);
    void session()
      .then((value) => {
        if (!live) return;
        const id = value?.id ?? null;
        if (id !== remembered.current) {
          remembered.current = id;
          setToday(undefined);
          setSelected("");
          setMonthChoice("");
          setAgenda(undefined);
          setTodayAgenda(undefined);
          setMonthData(undefined);
          setPending([]);
          const upcoming =
            !!id &&
            new URLSearchParams(window.location.search).get("todo") ===
              "upcoming";
          setOpenUpcoming(upcoming);
          setPanel(upcoming ? "To-do" : undefined);
        }
        setAccount(value);
        window.dispatchEvent(
          new CustomEvent(workspaceAccountEvent, { detail: id }),
        );
      })
      .catch(() => {
        if (live) setAccountError(true);
      });
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      live = false;
      window.clearInterval(tick);
    };
  }, [attempt]);
  useEffect(() => {
    if (!owner) return;
    try {
      setQuote(localStorage.getItem("almostflow.quote." + owner) !== "hidden");
      setPinnedQuote(
        localStorage.getItem("almostflow.quote-text." + owner) ?? "",
      );
    } catch {}
    function onCapture(event: Event) {
      const detail = (event as CustomEvent<CaptureRecord>).detail;
      if (detail?.owner === owner && detail.kind === "Task") refresh();
    }
    const cycle = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) refresh();
    }, 30_000);
    const customize = () => setPanel("Customize Today");
    window.addEventListener("almostflow:customize-today", customize);
    window.addEventListener("online", refresh);
    window.addEventListener(captureSavedEvent, onCapture);
    return () => {
      window.clearInterval(cycle);
      window.removeEventListener("almostflow:customize-today", customize);
      window.removeEventListener("online", refresh);
      window.removeEventListener(captureSavedEvent, onCapture);
    };
  }, [owner]);
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    setTaskError(false);
    void (async () => {
      await syncTasks(owner).catch(() => {});
      const entries = await queuedTasks(owner).catch(() => []);
      if (!controller.signal.aborted) setPending(entries);
      const result = await plannerRequest<TodayRecord>(owner, "/home/today", {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setToday(result);
    })().catch(() => {
      if (!controller.signal.aborted) setTaskError(true);
    });
    return () => controller.abort();
  }, [owner, attempt]);
  useEffect(() => {
    if (!owner || !day) return;
    const controller = new AbortController();
    setAgendaError(false);
    if (today?.day && today.day !== day) {
      void plannerRequest<CalendarDayRecord>(
        owner,
        "/events?day=" + today.day,
        { signal: controller.signal },
      )
        .then((data) => {
          if (!controller.signal.aborted) setTodayAgenda(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) setAgendaError(true);
        });
    }
    void plannerRequest<CalendarDayRecord>(owner, "/events?day=" + day, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setAgenda(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAgendaError(true);
      });
    return () => controller.abort();
  }, [owner, day, today?.day, attempt]);
  useEffect(() => {
    if (!owner || !month) return;
    const controller = new AbortController();
    setMonthError(false);
    void plannerRequest<CalendarRangeRecord>(
      owner,
      "/events?monthOf=" + month,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setMonthData(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMonthError(true);
      });
    return () => controller.abort();
  }, [owner, month, attempt]);

  async function queue(title?: string, task?: TaskRecord) {
    if (!owner || !today) return false;
    const id = task?.id ?? crypto.randomUUID();
    if (mutations.current.has(id)) return false;
    mutations.current.add(id);
    try {
      await enqueueTask({
        owner,
        operationId: title ? id : "complete:" + id,
        taskId: id,
        ...(title
          ? {
              body: {
                id,
                title,
                projectId: null,
                priority: "NORMAL",
                plannedDay: today.day,
              },
            }
          : {}),
      });
      setPending(await queuedTasks(owner));
      setNotice("Saved on this device. Waiting to sync.");
      refresh();
      return true;
    } catch {
      setNotice("Couldn’t save the task on this device. Try again.");
      return false;
    } finally {
      mutations.current.delete(id);
    }
  }
  const current = today && projectQueue(today, pending);
  const lists = current && todayTasks(current);
  const visibleAgenda = agenda?.day === day ? agenda.items : undefined;
  const monthDays = monthData?.startDay === month ? monthData.days : [];
  const tasks = lists ? [...lists.priorities, ...lists.anytime] : [];
  const open = tasks.filter((task) => task.status === "OPEN");
  const done = tasks.filter((task) => task.status === "COMPLETED");
  const chosen = open.find((t) => t.id === pick) ?? open[0];
  const show = completed ? done : open;
  const currentEvents =
    agenda?.day === current?.day && agenda
      ? agenda.items
      : todayAgenda && todayAgenda.day === current?.day
        ? todayAgenda.items
        : monthDays.find((d) => d.day === current?.day)?.items;
  const clock =
    now === undefined
      ? undefined
      : calendarDateTime(new Date(now), timezone).slice(11);
  const unavailable = accountError || taskError;
  const status = pending[0]?.blocked
    ? "A task needs attention in Tasks."
    : pending.length
      ? pending.length + " task changes waiting to sync."
      : notice.startsWith("Saved on this device")
        ? "Tasks synced."
        : notice;
  const todo = (task: TaskRecord) => {
    void queue(undefined, task);
  };
  const add = (title: string) => queue(title);
  const openPanel =
    (name: Panel): MouseEventHandler<HTMLButtonElement> =>
    (event) => {
      event.currentTarget.focus({ preventScroll: true });
      if (name === "To-do") setOpenUpcoming(false);
      setPanel(name);
    };
  const water = useWater(owner, today?.day, timezone);
  const hour = Number(clock?.slice(0, 2) ?? 12);
  const name = account?.displayName?.trim().split(/\s+/)[0];
  const greet =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  function focusInput() {
    showCompleted(false);
    document.getElementById("today-input")?.focus();
  }
  return (
    <main className={s.day}>
      <a className={common.skipLink} href="#today-content">
        Skip to content
      </a>
      <header className={s.portable}>
        <Brand href="/today" label="Almostflow today" />
        <button
          className={s.icon}
          aria-label="Browse workspace"
          onClick={() => window.dispatchEvent(new Event(workspaceMenuEvent))}
        >
          <Icon name="search" />
        </button>
      </header>
      <div id="today-content" tabIndex={-1} className={styles.skipContent}>
        {status && (
          <p role="status" className={s.status}>
            {status}
          </p>
        )}
        {unavailable && (
          <p role="alert">
            Some planner data couldn’t load.{" "}
            <button className={styles.quiet} onClick={refresh}>
              Try again
            </button>
          </p>
        )}
        {account === null ? (
          <p>
            <Link prefetch={false} href="/signin">
              Sign in
            </Link>{" "}
            to open Today.
          </p>
        ) : current && owner && lists ? (
          <>
            <header className={s.intro}>
              <div>
                <h1>
                  {greet}
                  {name ? ", " + name : ""}
                  <span>.</span>
                </h1>
                <div className={s.date}>
                  <time>
                    {dateLabel.format(new Date(current.day + "T00:00:00Z"))}
                  </time>
                  <i />
                  <time role="img" aria-label={"Local time " + clock}>
                    {clock}
                  </time>
                </div>
              </div>
              <div className={s.commands}>
                <Link prefetch={false} href="/plan">
                  <Icon name="moon" size={17} />
                  Plan tomorrow
                </Link>
                <button
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    window.dispatchEvent(new Event("almostflow:capture"));
                  }}
                >
                  <Icon name="add" size={17} />
                  Quick add
                </button>
              </div>
            </header>
            <div className={s.columns}>
              <div className={s.work}>
                <FocusCard
                  key={owner}
                  owner={owner}
                  task={chosen}
                  events={currentEvents}
                  now={now ?? 0}
                  revision={attempt}
                  onAdd={focusInput}
                  canSwitch={open.length > 1}
                  onSwitch={() =>
                    setPick(
                      open[
                        (open.findIndex((t) => t.id === chosen?.id) + 1) %
                          open.length
                      ].id,
                    )
                  }
                />
                <section className={s.panel + " " + s.todo} aria-label="To-do">
                  <header>
                    <h2>Tasks</h2>
                    <span className={s.count}>
                      {done.length}/{tasks.length}
                    </span>
                    <div className={s.filters}>
                      <button
                        aria-pressed={!completed}
                        onClick={() => showCompleted(false)}
                      >
                        Open
                      </button>
                      <button
                        aria-pressed={completed}
                        onClick={() => showCompleted(true)}
                      >
                        Done
                      </button>
                    </div>
                    <button
                      ref={todoOpener}
                      className={s.icon}
                      aria-label="Expand To-do"
                      onClick={openPanel("To-do")}
                    >
                      <Icon name="expand" size={17} />
                    </button>
                  </header>
                  <ul className={s.tasks}>
                    {show.slice(0, expanded ? undefined : 5).map((task) => (
                      <li
                        key={task.id}
                        data-priority={lists.priorities.includes(task)}
                      >
                        <label>
                          <input
                            type="checkbox"
                            disabled={completed}
                            checked={completed}
                            onChange={() => todo(task)}
                          />
                          <span>{task.title}</span>
                        </label>
                        {!!task.estimatedMinutes && (
                          <small>{task.estimatedMinutes} min</small>
                        )}
                        {!completed && (
                          <button
                            className={s.icon}
                            aria-pressed={chosen?.id === task.id}
                            aria-label={"Focus on " + task.title}
                            title="Make this your focus"
                            onClick={() => setPick(task.id)}
                          >
                            <Icon name="target" size={17} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {show.length > 5 && (
                    <button
                      className={s.subtle}
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded ? "Show less" : "Show all " + show.length}
                    </button>
                  )}
                  {!show.length && (
                    <p className={s.blank}>
                      {completed
                        ? "Finished tasks will appear here."
                        : done.length
                          ? "You’ve finished today’s list."
                          : "Add your first priority for today."}
                    </p>
                  )}
                  <AddTask
                    compact
                    onAdd={async (title) => {
                      const saved = await add(title);
                      if (saved) showCompleted(false);
                      return saved;
                    }}
                  />
                </section>
                <Publishing key={owner} owner={owner} day={current.day} />
                <WaterStrip water={water} onOpen={openPanel("Water")} />
              </div>
              <Timeline
                key={owner}
                owner={owner}
                today={current.day}
                day={day}
                timezone={timezone}
                clock={clock ?? ""}
                revision={attempt}
                monthData={monthDays}
                events={visibleAgenda}
                onSelect={(d) => {
                  setSelected(d === current.day ? "" : d);
                  setMonthChoice(monthAt(d));
                }}
                onOpenHabits={openPanel("Habits")}
                onOpenCalendar={openPanel("Calendar")}
              >
                <MonthPicker
                  month={month}
                  selected={day}
                  today={current.day}
                  days={monthDays}
                  onChangeMonth={setMonthChoice}
                  onSelect={(d) => {
                    setSelected(d === current.day ? "" : d);
                    setMonthChoice(monthAt(d));
                  }}
                />
              </Timeline>
            </div>
            {(agendaError || monthError) && (
              <p role="alert">
                Some calendar entries couldn’t load.{" "}
                <button className={styles.quiet} onClick={refresh}>
                  Retry
                </button>
              </p>
            )}
            {quote && (
              <footer className={s.thought}>
                <Icon name="spark" size={15} />
                <span>{pinnedQuote || dailyPrompt(current.day)}</span>
                <button
                  className={s.icon}
                  aria-label="Edit daily prompt"
                  onClick={openPanel("Customize Today")}
                >
                  <Icon name="customize" size={15} />
                </button>
              </footer>
            )}
            {panel && (
              <PlannerDialog
                title={panel}
                wide={panel !== "Customize Today"}
                workspace={panel !== "Customize Today"}
                returnFocus={
                  panel === "To-do" && openUpcoming ? todoOpener : undefined
                }
                onClose={() => setPanel(undefined)}
              >
                {panel === "Calendar" && (
                  <CalendarView
                    owner={owner}
                    timezone={timezone}
                    initialDay={day}
                    onChanged={refresh}
                  />
                )}
                {panel === "To-do" && (
                  <TaskPlanner
                    owner={owner}
                    today={current}
                    revision={attempt}
                    openUpcoming={openUpcoming}
                    pendingCompletions={pending
                      .filter((entry) => !entry.body && !entry.blocked)
                      .map((entry) => entry.taskId)}
                    onChange={refresh}
                    onComplete={todo}
                    onAdd={add}
                    syncStatus={status}
                  />
                )}
                {panel === "Habits" && (
                  <HabitPlanner
                    owner={owner}
                    initialDay={current.day}
                    onChanged={refresh}
                  />
                )}
                {panel === "Water" && (
                  <WaterDashboard
                    day={current.day}
                    timezone={timezone}
                    water={water}
                  />
                )}
                {panel === "Customize Today" && (
                  <div className={styles.waterForm}>
                    <label className={styles.inline}>
                      <input
                        type="checkbox"
                        checked={quote}
                        onChange={(event) => {
                          setQuote(event.target.checked);
                          try {
                            localStorage.setItem(
                              "almostflow.quote." + owner,
                              event.target.checked ? "visible" : "hidden",
                            );
                          } catch {}
                        }}
                      />
                      Show the quote
                    </label>
                    <label>
                      Pinned motivation
                      <input
                        className={styles.field}
                        value={pinnedQuote}
                        maxLength={100}
                        placeholder="Make time for what matters."
                        onChange={(event) => {
                          setPinnedQuote(event.target.value);
                          try {
                            localStorage.setItem(
                              "almostflow.quote-text." + owner,
                              event.target.value,
                            );
                          } catch {}
                        }}
                      />
                    </label>
                  </div>
                )}
              </PlannerDialog>
            )}
          </>
        ) : (
          !unavailable && <p role="status">Loading Today…</p>
        )}
      </div>
    </main>
  );
}
