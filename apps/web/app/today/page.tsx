"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  CalendarDayRecord,
  CalendarEventRecord as Block,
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
import { BlockTime, CalendarView } from "../calendar/calendar-view";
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
import { AgendaHistoryView } from "./agenda-history";
import { MatrixClock } from "./matrix-clock";
import { AddTask, TaskList, TaskPlanner } from "./planner-tasks";
import styles from "../planner.module.css";

type Panel =
  "Agenda" | "Calendar" | "To-do" | "Weekly review" | "Customize Today";
const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const weekday = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  timeZone: "UTC",
});
const dayDate = (day: string) => new Date(day + "T00:00:00Z");

function Expand({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      className={styles.iconButton}
      type="button"
      aria-label={"Expand " + name}
      onClick={onClick}
    >
      <Icon name="expand" size={19} />
    </button>
  );
}

function Agenda({
  blocks,
  day,
  timezone,
  blocked,
  onCheck,
  onSelect,
}: {
  blocks: Block[];
  day: string;
  timezone: string;
  blocked: string | undefined;
  onCheck: (block: Block) => void;
  onSelect?: (block: Block) => void;
}) {
  return (
    <>
      <p className={styles.muted}>
        {weekday.format(dayDate(day))} ·{" "}
        {blocks.filter(({ completed }) => completed).length} of {blocks.length}{" "}
        done
      </p>
      {blocks.length ? (
        <ul className={styles.rows}>
          {blocks.map((block) => (
            <li
              key={blockKey(block)}
              className={styles.checkRow}
              data-kind={block.kind}
              data-completed={block.completed}
            >
              <time dateTime={block.startsAt}>
                {calendarDateTime(new Date(block.startsAt), timezone).slice(11)}
              </time>
              <input
                type="checkbox"
                aria-label={"Complete " + block.title}
                checked={block.completed}
                disabled={blocked === blockKey(block)}
                onChange={() => onCheck(block)}
              />
              <div>
                {onSelect ? (
                  <button
                    type="button"
                    className={styles.agendaTitle}
                    onClick={() => onSelect(block)}
                  >
                    {block.title}
                  </button>
                ) : (
                  <strong>{block.title}</strong>
                )}
                {block.kind !== "BLOCK" && (
                  <span className={styles.kind} data-kind={block.kind}>
                    {calendarKinds[block.kind]}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>No time blocks for this day.</p>
      )}
    </>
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
  const [blockDetails, setBlockDetails] = useState<Block>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [accountError, setAccountError] = useState(false);
  const [taskError, setTaskError] = useState(false);
  const [agendaError, setAgendaError] = useState(false);
  const [monthError, setMonthError] = useState(false);
  const [checking, setChecking] = useState<string>();
  const [now, setNow] = useState<number>();
  const [quote, setQuote] = useState(true);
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
          setPanel(undefined);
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
    } catch {}
    function onCapture(event: Event) {
      const detail = (event as CustomEvent<CaptureRecord>).detail;
      if (detail?.owner === owner && detail.kind === "Task") refresh();
    }
    const cycle = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) refresh();
    }, 30_000);
    window.addEventListener("online", refresh);
    window.addEventListener(captureSavedEvent, onCapture);
    return () => {
      window.clearInterval(cycle);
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
  async function check(block: Block) {
    if (!owner || checking) return;
    setChecking(blockKey(block));
    const mark = (completed: boolean) =>
      setAgenda(
        (previous) =>
          previous && {
            ...previous,
            items: previous.items.map((item) =>
              blockKey(item) === blockKey(block)
                ? { ...item, completed }
                : item,
            ),
          },
      );
    mark(!block.completed);
    try {
      await plannerRequest(owner, "/events/" + block.id + "/completion", {
        method: "PUT",
        body: {
          completed: !block.completed,
          occurrenceDay: block.recurrence?.day,
        },
      });
      setNotice(
        block.completed ? "Agenda item reopened." : "Agenda item completed.",
      );
    } catch {
      mark(block.completed);
      setNotice("Couldn’t update the agenda. Try again.");
    } finally {
      setChecking(undefined);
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
  const agendaView = (expanded = false) =>
    visibleAgenda ? (
      <Agenda
        blocks={visibleAgenda}
        day={day}
        timezone={timezone}
        blocked={checking}
        onCheck={(block) => void check(block)}
        onSelect={expanded ? setBlockDetails : undefined}
      />
    ) : agendaError ? (
      <p role="alert">
        Couldn’t load the agenda.{" "}
        <button className={styles.quiet} type="button" onClick={refresh}>
          Retry
        </button>
      </p>
    ) : (
      <p role="status">Loading agenda…</p>
    );
  return (
    <main className={styles.shell}>
      <WorkspaceHeader contentId="today-content">
        <nav className={styles.inline} aria-label="Dashboard tools">
          <button
            type="button"
            className={styles.quiet}
            onClick={() => window.dispatchEvent(new Event(workspaceMenuEvent))}
          >
            <Icon name="search" size={17} /> Find a page
          </button>
          {owner && (
            <button
              className={styles.iconButton}
              type="button"
              aria-label="Customize Today"
              onClick={() => setPanel("Customize Today")}
            >
              <Icon name="customize" size={19} />
            </button>
          )}
        </nav>
      </WorkspaceHeader>
      <div id="today-content" tabIndex={-1} className={styles.skipContent}>
        <h1 className={styles.visuallyHidden}>Today</h1>
        <div className={styles.hero}>
          {quote ? (
            <p className={styles.quote}>Make time for what matters.</p>
          ) : (
            <span />
          )}
          <div className={styles.dateline}>
            {today && (
              <span className={styles.date}>
                <Icon name="calendar" size={17} />
                {dayLabel.format(dayDate(today.day))}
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
              <section className={styles.card} aria-labelledby="home-agenda">
                <div className={styles.cardHeading}>
                  <h2 id="home-agenda">Agenda</h2>
                  <Expand
                    name="Agenda"
                    onClick={() => {
                      setBlockDetails(undefined);
                      setPanel("Agenda");
                    }}
                  />
                </div>
                {agendaView()}
              </section>
              <section className={styles.card} aria-labelledby="home-calendar">
                <div className={styles.cardHeading}>
                  <h2 id="home-calendar">Calendar</h2>
                  <Expand
                    name="Calendar"
                    onClick={() => setPanel("Calendar")}
                  />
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
                  <h3>{dayLabel.format(dayDate(day))}</h3>
                  {calendarRows.length ? (
                    <ul className={styles.rows}>
                      {calendarRows.map((block) => (
                        <li
                          key={blockKey(block)}
                          className={styles.calendarSummaryRow}
                        >
                          <strong>{block.title}</strong>
                          <span className={styles.muted}>
                            <BlockTime block={block} timezone={timezone} />
                            {" · "}
                            <span
                              className={styles.kind}
                              data-kind={block.kind}
                            >
                              {calendarKinds[block.kind]}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.muted}>
                      {visibleAgenda
                        ? "No meetings or appointments."
                        : "Loading selected date…"}
                    </p>
                  )}
                </div>
              </section>
              <section
                className={styles.card + " " + styles.taskCard}
                aria-labelledby="home-todo"
              >
                <div className={styles.cardHeading}>
                  <h2 id="home-todo">To-do</h2>
                  <Expand name="To-do" onClick={() => setPanel("To-do")} />
                </div>
                <h3>Priorities</h3>
                {lists.priorities.length ? (
                  <TaskList items={lists.priorities} onComplete={todo} />
                ) : (
                  <p className={styles.muted}>No priorities for today.</p>
                )}
                <h3>Anytime today</h3>
                {lists.anytime.length ? (
                  <TaskList items={lists.anytime} onComplete={todo} />
                ) : (
                  <p className={styles.muted}>
                    Add a task to plan it for today.
                  </p>
                )}
                <AddTask onAdd={add} />
              </section>
            </div>
            <footer className={styles.footer}>
              <Link
                className={styles.quiet}
                href={"/plan?day=" + shiftCalendarDay(current.day, 1)}
              >
                <Icon name="calendar" />
                Plan tomorrow
                <Icon name="next" size={18} />
              </Link>
              <button
                className={styles.quiet}
                type="button"
                onClick={() => setPanel("Weekly review")}
              >
                <Icon name="chart" />
                Weekly review
                <Icon name="next" size={18} />
              </button>
            </footer>
            {panel && (
              <PlannerDialog
                title={panel}
                wide={panel !== "Customize Today"}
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
                    onChange={refresh}
                    onComplete={todo}
                    onAdd={add}
                  />
                )}
                {panel === "Agenda" && (
                  <div className={styles.details}>
                    <section className={styles.card}>
                      {agendaView(true)}
                    </section>
                    <section className={styles.card}>
                      {blockDetails ? (
                        <>
                          <h3>{blockDetails.title}</h3>
                          <p>
                            <BlockTime
                              block={blockDetails}
                              timezone={timezone}
                            />
                          </p>
                          <p>{calendarKinds[blockDetails.kind]}</p>
                        </>
                      ) : (
                        <p>Select an agenda item to see its details.</p>
                      )}
                      <button
                        type="button"
                        className={styles.quiet}
                        onClick={() => setPanel("Calendar")}
                      >
                        Open calendar
                      </button>
                    </section>
                    {notice && <p role="status">{notice}</p>}
                  </div>
                )}
                {panel === "Weekly review" && (
                  <AgendaHistoryView owner={owner} today={current.day} />
                )}
                {panel === "Customize Today" && (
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
