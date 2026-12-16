"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEventHandler,
  type Ref,
} from "react";
import Link from "next/link";
import type {
  CalendarDayRecord,
  CalendarRangeRecord,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import {
  blockKey,
  calendarDateTime,
  calendarKinds,
  monthAt,
  shiftCalendarDay,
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
import { WorkspaceHeader } from "../workspace-header";
import { HabitPlanner, HomeHabits } from "../habits/timetable";
import { WaterStrip, WaterDashboard, useWater } from "./water";
import { FocusStrip } from "./focus-strip";
import { dailyPrompt } from "../studio/motivation";
import { MatrixClock } from "./matrix-clock";
import { AddTask, TaskList, TaskPlanner } from "./planner-tasks";
import styles from "../planner.module.css";

type Panel = "Habits" | "Calendar" | "To-do" | "Water" | "Customize Today";
const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const dayDate = (day: string) => new Date(day + "T00:00:00Z");

function Expand({
  name,
  onClick,
  buttonRef,
}: {
  name: string;
  onClick: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      className={styles.iconButton}
      ref={buttonRef}
      type="button"
      aria-label={"Expand " + name}
      onClick={onClick}
    >
      <Icon name="expand" size={19} />
    </button>
  );
}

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
  const [selected, setSelected] = useState("");
  const [monthChoice, setMonthChoice] = useState("");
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
  }, [owner, day, attempt]);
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
  const calendarRows =
    visibleAgenda?.filter(({ kind }) => kind !== "BLOCK") ?? [];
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
  return (
    <main className={styles.shell + " " + styles.today}>
      <WorkspaceHeader contentId="today-content" quiet>
        <button
          className={styles.quiet}
          type="button"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            window.dispatchEvent(new Event(workspaceMenuEvent));
          }}
        >
          <Icon name="search" size={17} /> Browse workspace
        </button>
      </WorkspaceHeader>
      <div id="today-content" tabIndex={-1} className={styles.skipContent}>
        <h1 className={styles.visuallyHidden}>Today</h1>
        <div className={styles.hero}>
          <div className={styles.intention}>
            {quote ? (
              <p className={styles.quote}>
                {pinnedQuote || dailyPrompt(current?.day ?? "")}
              </p>
            ) : (
              <span />
            )}
            {current &&
              now &&
              (() => {
                const schedule =
                  agenda?.day === current.day
                    ? agenda.items
                    : (monthDays.find((d) => d.day === current.day)?.items ??
                      []);
                const remaining = schedule
                  .filter((e) => Date.parse(e.endsAt) > now)
                  .sort(
                    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
                  );
                const active = remaining.find(
                  (e) => Date.parse(e.startsAt) <= now,
                );
                const next = remaining.find(
                  (e) => Date.parse(e.startsAt) > now,
                );
                const tasks = [
                  ...(lists?.priorities ?? []),
                  ...(lists?.anytime ?? []),
                ].filter((t) => t.status === "OPEN");
                return (
                  <div className={styles.flow}>
                    <Link href={active ? "/calendar" : "/focus"}>
                      <b>Now</b>
                      {active?.title ?? tasks[0]?.title ?? "Start focus"}
                    </Link>
                    <Link href={next ? "/calendar" : "/plan"}>
                      <b>Next</b>
                      {next
                        ? calendarDateTime(
                            new Date(next.startsAt),
                            timezone,
                          ).slice(11) +
                          " " +
                          next.title
                        : "Plan tomorrow"}
                    </Link>
                  </div>
                );
              })()}
          </div>
          <div className={styles.dateline}>
            {today && (
              <span className={styles.date}>
                {dayLabel
                  .format(dayDate(today.day))
                  .replace(/^(\w+) (\d)/, "$1, $2")}
              </span>
            )}
            {clock && <MatrixClock value={clock} className={styles.clock} />}
          </div>
        </div>
        {status && <p role="status">{status}</p>}
        {unavailable && (
          <p role="alert">
            Some planner data couldn’t load.{" "}
            <button type="button" className={styles.quiet} onClick={refresh}>
              Try again
            </button>
          </p>
        )}
        {account === null ? (
          <p>
            <Link href="/signin">Sign in</Link> to open Today.
          </p>
        ) : current && owner && lists ? (
          <>
            <div className={styles.board}>
              <section className={styles.card} aria-labelledby="home-habits">
                <div className={styles.cardHeading}>
                  <h2 id="home-habits">Habits</h2>
                  <Expand name="Habits" onClick={openPanel("Habits")} />
                </div>
                <HomeHabits
                  owner={owner}
                  day={current.day}
                  revision={attempt}
                  onOpen={openPanel("Habits")}
                />
              </section>
              <section
                className={styles.card + " " + styles.taskCard}
                aria-labelledby="home-todo"
              >
                <div className={styles.cardHeading}>
                  <h2 id="home-todo">To-do</h2>
                  <Expand
                    name="To-do"
                    onClick={openPanel("To-do")}
                    buttonRef={todoOpener}
                  />
                </div>
                <h3>Priorities</h3>
                {lists.priorities.length ? (
                  <TaskList items={lists.priorities} onComplete={todo} />
                ) : (
                  <p className={styles.muted}>No priorities for today.</p>
                )}
                {lists.anytime.length > 0 && (
                  <>
                    <h3>Anytime today</h3>
                    <TaskList items={lists.anytime} onComplete={todo} />
                  </>
                )}
                <AddTask onAdd={add} compact />
                <Link
                  className={styles.planLink}
                  href={"/plan?day=" + shiftCalendarDay(current.day, 1)}
                >
                  Plan tomorrow
                </Link>
              </section>
              <section className={styles.card} aria-labelledby="home-calendar">
                <div className={styles.cardHeading}>
                  <h2 id="home-calendar">Calendar</h2>
                  <Expand name="Calendar" onClick={openPanel("Calendar")} />
                </div>
                <MonthPicker
                  month={month}
                  selected={day}
                  today={current.day}
                  days={monthDays}
                  onChangeMonth={setMonthChoice}
                  onSelect={(value) => {
                    setSelected(value);
                    setMonthChoice(monthAt(value));
                  }}
                />
                {monthError && (
                  <button
                    type="button"
                    className={styles.quiet}
                    onClick={refresh}
                  >
                    Retry month markers
                  </button>
                )}
                <div className={styles.summary}>
                  {calendarRows.length ? (
                    <ul className={styles.rows}>
                      {calendarRows.map((block) => (
                        <li
                          key={blockKey(block)}
                          className={styles.calendarSummaryRow}
                          data-kind={block.kind}
                        >
                          <time dateTime={block.startsAt}>
                            {calendarDateTime(
                              new Date(block.startsAt),
                              timezone,
                            ).slice(11)}
                          </time>
                          <span>{block.title}</span>
                          <span className={styles.visuallyHidden}>
                            {calendarKinds[block.kind]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.muted}>
                      {visibleAgenda
                        ? "No meetings or appointments."
                        : agendaError
                          ? "Unable to load this date."
                          : "Loading selected date…"}
                    </p>
                  )}
                </div>
              </section>
            </div>
            <div className={styles.utilities}>
              <FocusStrip owner={owner} />
              <WaterStrip water={water} onOpen={openPanel("Water")} />
            </div>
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
