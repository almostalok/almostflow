"use client";

import type { DailyPlanRecord as Plan } from "@almostflow/contracts/execution";
import { freeMinutes } from "../calendar/free-minutes";
import { readAll } from "../execution-pages";
import { plannerRequest } from "../planner-client";
import type { CalendarDayRecord } from "@almostflow/contracts/execution";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useState, type FormEvent } from "react";
import { calendarDateTime } from "@almostflow/contracts/planner";
import planUi from "./plan.module.css";
import { Icon } from "../ui-icon";
import { session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type Item = Plan["items"][number];
type Task = { id: string; title: string; status: string };

function tomorrow(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value;
  const date = new Date(
    `${value("year")}-${value("month")}-${value("day")}T00:00:00Z`,
  );
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export default function Planner() {
  const [owner, setOwner] = useState("");
  const [calendar, setCalendar] = useState<CalendarDayRecord>();
  const [free, setFree] = useState<number | null>();
  const [day, setDay] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [draft, setDraft] = useState<Item[]>([]);
  const [taskList, setTaskList] = useState<Task[]>([]);
  const [checking, setChecking] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    void session()
      .then((account) => {
        if (!alive) return;
        setSignedIn(!!account);
        setOwner(account?.id ?? "");
        if (account)
          setDay((current) => {
            if (current) return current;
            const requested = new URLSearchParams(window.location.search).get(
              "day",
            );
            if (
              requested &&
              !requested.startsWith("0000") &&
              /^\d{4}-\d{2}-\d{2}$/.test(requested)
            ) {
              const date = new Date(requested + "T00:00:00Z");
              if (
                !Number.isNaN(date.valueOf()) &&
                date.toISOString().slice(0, 10) === requested
              )
                return requested;
            }
            return tomorrow(account.timezone ?? "UTC");
          });
      })
      .catch(() => {
        if (alive) setNotice("Couldn’t connect to your workspace.");
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, [retry]);

  useEffect(() => {
    if (!day || !owner || !signedIn) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFree(undefined);
    setCalendar(undefined);
    void plannerRequest<CalendarDayRecord>(owner, "/events?day=" + day, {
      signal,
    })
      .then((calendar) => {
        if (!signal.aborted) {
          setCalendar(calendar);
          setFree(freeMinutes(day, calendar.timezone, calendar.items));
        }
      })
      .catch(() => {
        if (!signal.aborted) setFree(null);
      });
    void Promise.all([
      plannerRequest<Plan>(owner, "/daily-plans/" + day, { signal }),
      readAll<Task>("/tasks", owner, signal),
    ])
      .then(([saved, tasks]) => {
        if (!signal.aborted) {
          setPlan(saved);
          setDraft(saved.items);
          setTaskList(tasks);
          setDirty(false);
        }
      })
      .catch(() => {
        if (!signal.aborted) setNotice("Couldn’t load the selected plan.");
      });
    return () => controller.abort();
  }, [day, owner, signedIn, retry]);

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title")).trim();
    if (!title || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const task = await plannerRequest<Task>(owner, "/tasks", {
        method: "POST",
        body: { id: crypto.randomUUID(), title },
      });
      setTaskList([...taskList, task]);
      revise([...draft, { taskId: task.id, title, plannedMinutes: 30 }]);
      form.reset();
    } catch {
      setNotice("Couldn’t add a task. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function revise(items: Item[]) {
    setDraft(items);
    setDirty(true);
  }

  function move(index: number, direction: number) {
    const next = draft.slice();
    const other = index + direction;
    if (other < 0 || other >= next.length) return;
    [next[index], next[other]] = [next[other], next[index]];
    revise(next);
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = new FormData(event.currentTarget).get("task");
    const task = taskList.find(({ id: taskId }) => taskId === id);
    if (task)
      revise([
        ...draft,
        { taskId: task.id, title: task.title, plannedMinutes: 30 },
      ]);
  }

  async function persist(approval: boolean | "reopen") {
    if (!plan) return;
    setBusy(true);
    setNotice("");
    try {
      if ((await session())?.id !== owner) {
        setSignedIn(false);
        return;
      }
      let version = plan.version;
      const endpoint = "/daily-plans/" + day;
      if (dirty && approval !== "reopen") {
        const data = await plannerRequest<Plan>(owner, endpoint, {
          method: "PUT",
          body: {
            version,
            items: draft.map(({ taskId, plannedMinutes }) => ({
              taskId,
              plannedMinutes,
            })),
          },
        });
        setPlan(data);
        setDraft(data.items);
        setDirty(false);
        version = data.version;
      }
      if (approval) {
        const data = await plannerRequest<Plan>(
          owner,
          endpoint + (approval === "reopen" ? "/reopen" : "/approve"),
          { method: "POST", body: { version } },
        );
        setPlan(data);
        setDraft(data.items);
        setDirty(false);
      }
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Couldn’t save your plan. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const minutes = draft.reduce((sum, t) => sum + t.plannedMinutes, 0);
  const available = taskList.filter(
    (task) =>
      task.status === "OPEN" && !draft.some(({ taskId }) => taskId === task.id),
  );
  const invalid = draft.some(
    (item) =>
      !Number.isInteger(item.plannedMinutes) ||
      item.plannedMinutes < 1 ||
      item.plannedMinutes > 1440,
  );
  const full = free != null && minutes > free;
  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <Link href="/tasks">Tasks and projects</Link>
      </WorkspaceHeader>
      <div className={planUi.page} id="workspace-content" tabIndex={-1}>
        <header>
          <div>
            <h1>Plan your day</h1>
            <p>Choose three priorities and make sure they fit.</p>
          </div>
          <input
            id="plan-date"
            aria-label="Plan date"
            type="date"
            value={day}
            disabled={busy || !signedIn}
            onChange={(event) => {
              if (
                !event.target.value ||
                (dirty && !confirm("Discard unsaved changes?"))
              )
                return;
              setPlan(undefined);
              setDraft([]);
              setNotice("");
              setDay(event.target.value);
            }}
          />
        </header>
        {notice && (
          <p role="alert">
            {notice}{" "}
            <button
              onClick={() => {
                if (!dirty || confirm("Discard unsaved changes?")) {
                  setNotice("");
                  setRetry((value) => value + 1);
                }
              }}
            >
              Refresh
            </button>
          </p>
        )}
        {checking ? (
          <p role="status">Checking your session…</p>
        ) : !signedIn ? (
          <p>
            <Link href="/signin">Sign in</Link> to prepare a daily plan.
          </p>
        ) : !plan ? (
          !notice && <p role="status">Loading your plan…</p>
        ) : (
          <div className={planUi.layout}>
            <section
              className={styles.card}
              aria-label="Daily plan"
              aria-busy={busy}
            >
              <div className={styles.heading}>
                <h2>Priorities</h2>
                <span className={planUi.tag} role="status">
                  {plan.approvedAt
                    ? "Approved"
                    : dirty
                      ? "Unsaved changes"
                      : plan.version
                        ? "Draft saved"
                        : "Draft"}
                </span>
              </div>
              <ol className={planUi.list}>
                {draft.map((item, index) => (
                  <li key={item.taskId}>
                    <b>{index + 1}</b>
                    <strong>{item.title}</strong>
                    {plan.approvedAt ? (
                      <span>{item.plannedMinutes} min</span>
                    ) : (
                      <div className={styles.controls}>
                        <label>
                          <input
                            aria-label={"Minutes for " + item.title}
                            type="number"
                            min="1"
                            max="1440"
                            disabled={busy}
                            value={item.plannedMinutes || ""}
                            onChange={(event) =>
                              revise(
                                draft.map((t, i) =>
                                  index === i
                                    ? {
                                        ...t,
                                        plannedMinutes: Number(
                                          event.target.value,
                                        ),
                                      }
                                    : t,
                                ),
                              )
                            }
                          />{" "}
                          min
                        </label>
                        <button
                          aria-label={"Move up " + item.title}
                          title="Move up"
                          disabled={busy || !index}
                          onClick={() => move(index, -1)}
                        >
                          <Icon name="down" size={16} />
                        </button>
                        <button
                          aria-label={"Move down " + item.title}
                          title="Move down"
                          disabled={busy || index === draft.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <Icon name="down" size={16} />
                        </button>
                        <button
                          aria-label={"Remove " + item.title}
                          title="Remove"
                          disabled={busy}
                          onClick={() =>
                            revise(
                              draft.filter((t) => t.taskId !== item.taskId),
                            )
                          }
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              {!plan.approvedAt && draft.length < 100 && (
                <>
                  <form onSubmit={createTask}>
                    <input
                      name="title"
                      aria-label="New task"
                      placeholder={
                        draft.length
                          ? "Add another task"
                          : "What will you finish first?"
                      }
                      required
                      maxLength={200}
                      disabled={busy}
                    />
                    <button disabled={busy}>Create and add</button>
                  </form>
                  {available.length > 0 && (
                    <form onSubmit={add}>
                      <select
                        name="task"
                        aria-label="Task to plan"
                        disabled={busy}
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Choose an existing task
                        </option>
                        {available.map((task) => (
                          <option value={task.id} key={task.id}>
                            {task.title}
                          </option>
                        ))}
                      </select>
                      <button disabled={busy}>Add to plan</button>
                    </form>
                  )}
                  {draft.length > 3 && (
                    <button
                      disabled={busy}
                      onClick={() => revise(draft.slice(0, 3))}
                    >
                      Keep only the first three
                    </button>
                  )}
                </>
              )}
              <footer>
                {plan.approvedAt ? (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Return open tasks to the inbox until you approve the revised plan?",
                          )
                        )
                          void persist("reopen");
                      }}
                    >
                      Reopen plan
                    </button>
                    <Link href="/today">
                      Back to Today <Icon name="arrow" size={16} />
                    </Link>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy || !dirty || invalid}
                      onClick={() => void persist(false)}
                    >
                      Save draft
                    </button>
                    <button
                      type="button"
                      className={styles.primary}
                      disabled={busy || !draft.length || invalid}
                      onClick={() => void persist(true)}
                    >
                      Approve plan
                    </button>
                  </>
                )}
              </footer>
            </section>
            <aside className={styles.card}>
              <h2>Time available</h2>
              <p>09:00 – 18:00 · {plan.timezone}</p>
              <div className={planUi.capacity} data-over={full}>
                <strong>{minutes} min</strong> planned
                <progress
                  aria-label="Planned time"
                  max={Math.max(1, free ?? 0, minutes)}
                  value={minutes}
                />
                {free === undefined
                  ? "Checking calendar…"
                  : free === null
                    ? "Calendar unavailable"
                    : full
                      ? "Over by " + (minutes - free) + " min"
                      : free - minutes + " min left after bookings"}
              </div>
              <h3>On the calendar</h3>
              {calendar &&
                (!calendar.items.length ? (
                  <p>No meetings or blocks.</p>
                ) : (
                  calendar.items.map((event) => (
                    <div
                      key={event.id + event.startsAt}
                      className={planUi.booking}
                    >
                      <time>
                        {calendarDateTime(
                          new Date(event.startsAt),
                          calendar.timezone,
                        ).slice(11)}
                      </time>
                      {event.title}
                    </div>
                  ))
                ))}
              <Link href="/calendar">
                Open calendar <Icon name="arrow" size={16} />
              </Link>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
