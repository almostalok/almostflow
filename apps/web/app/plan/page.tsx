"use client";

import type { DailyPlanRecord as Plan } from "@almostflow/contracts/execution";
import { freeMinutes } from "../calendar/free-minutes";
import { readAll } from "../execution-pages";
import { plannerRequest } from "../planner-client";
import type { CalendarDayRecord } from "@almostflow/contracts/execution";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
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
    void plannerRequest<CalendarDayRecord>(owner, "/events?day=" + day, {
      signal,
    })
      .then((calendar) => {
        if (!signal.aborted)
          setFree(freeMinutes(day, calendar.timezone, calendar.items));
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
      const body = approval
        ? { version: plan.version }
        : {
            version: plan.version,
            items: draft.map(({ taskId, plannedMinutes }) => ({
              taskId,
              plannedMinutes,
            })),
          };
      const response = await api(
        `/daily-plans/${day}${approval === "reopen" ? "/reopen" : approval ? "/approve" : ""}`,
        {
          method: approval ? "POST" : "PUT",
          headers: {
            "X-Almostflow-Account": owner,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );
      if (response.status === 409) {
        setNotice("The saved plan changed. Refresh before trying again.");
        return;
      }
      if (!response.ok) throw new Error("Could not save plan");
      const { data }: { data: Plan } = await response.json();
      setPlan(data);
      setDraft(data.items);
      setDirty(false);
    } catch {
      setNotice("Couldn’t save your plan. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const minutes = draft.reduce((sum, t) => sum + t.plannedMinutes, 0);
  const available = taskList.filter(
    (task) =>
      task.status === "OPEN" && !draft.some(({ taskId }) => taskId === task.id),
  );
  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <Link href="/tasks">Tasks and projects</Link>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Night-before plan</h1>
        {notice && (
          <p role="alert" className={styles.notice}>
            {notice}{" "}
            <button
              className={styles.textButton}
              type="button"
              onClick={() => {
                if (!dirty || window.confirm("Discard unsaved changes?")) {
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
        ) : (
          <section
            className={styles.card}
            aria-label="Daily plan"
            aria-busy={busy}
          >
            <label htmlFor="plan-date">Plan date</label>{" "}
            <input
              id="plan-date"
              type="date"
              value={day}
              disabled={busy}
              onChange={(event) => {
                if (
                  !event.target.value ||
                  (dirty && !window.confirm("Discard unsaved changes?"))
                )
                  return;
                setPlan(undefined);
                setDraft([]);
                setNotice("");
                setDay(event.target.value);
              }}
            />
            {plan ? (
              <>
                <p className={styles.muted}>
                  {plan.approvedAt ? "Approved" : "Draft"} · {plan.timezone}
                </p>
                <h2>Your big three</h2>
                <p>
                  Put the three most important tasks first. Anything else goes
                  below them.
                </p>
                <p role="status">
                  {minutes} min planned ·{" "}
                  {free === undefined
                    ? "Checking calendar…"
                    : free === null
                      ? "Calendar unavailable"
                      : free +
                        " min free between 09:00 and 18:00 after calendar events."}{" "}
                  {free != null && minutes > free && (
                    <strong>Over by {minutes - free} min.</strong>
                  )}
                </p>
                {plan.approvedAt ? (
                  <button
                    type="button"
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
                ) : (
                  <>
                    {draft.length < 100 && (
                      <form className={styles.controls} onSubmit={createTask}>
                        <input
                          name="title"
                          aria-label="New task"
                          placeholder="New task"
                          required
                          maxLength={200}
                          disabled={busy}
                        />
                        <button disabled={busy}>Create and add</button>
                      </form>
                    )}
                    {draft.length > 3 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => revise(draft.slice(0, 3))}
                      >
                        Keep only the first three
                      </button>
                    )}
                  </>
                )}
                {!plan.approvedAt &&
                  available.length > 0 &&
                  draft.length < 100 && (
                    <form className={styles.form} onSubmit={add}>
                      <label htmlFor="plan-task">Task to plan</label>
                      <select id="plan-task" name="task">
                        {available.map((task) => (
                          <option value={task.id} key={task.id}>
                            {task.title}
                          </option>
                        ))}
                      </select>
                      <div>
                        <button type="submit" disabled={busy}>
                          Add to plan
                        </button>
                      </div>
                    </form>
                  )}
                {draft.length ? (
                  <ol className={styles.list}>
                    {draft.map((item, index) => (
                      <li key={item.taskId}>
                        <strong>
                          {index + 1}. {item.title}
                        </strong>
                        {plan.approvedAt ? (
                          <span>{item.plannedMinutes} min</span>
                        ) : (
                          <div className={styles.controls}>
                            <label>
                              Minutes{" "}
                              <input
                                aria-label={`Minutes for ${item.title}`}
                                type="number"
                                min={1}
                                max={1440}
                                value={item.plannedMinutes || ""}
                                disabled={busy}
                                onChange={(event) =>
                                  revise(
                                    draft.map((entry, i) =>
                                      i === index
                                        ? {
                                            ...entry,
                                            plannedMinutes: Number(
                                              event.target.value,
                                            ),
                                          }
                                        : entry,
                                    ),
                                  )
                                }
                              />
                            </label>
                            <button
                              type="button"
                              disabled={busy || index === 0}
                              onClick={() => move(index, -1)}
                            >
                              Move up
                            </button>
                            <button
                              type="button"
                              disabled={busy || index === draft.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              Move down
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                revise(
                                  draft.filter(
                                    ({ taskId }) => taskId !== item.taskId,
                                  ),
                                )
                              }
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={styles.muted}>No tasks in this plan yet.</p>
                )}
                {!plan.approvedAt && (
                  <div className={styles.controls}>
                    <button
                      className={styles.primary}
                      type="button"
                      disabled={
                        busy ||
                        !dirty ||
                        draft.some(
                          ({ plannedMinutes }) =>
                            !Number.isInteger(plannedMinutes) ||
                            plannedMinutes < 1 ||
                            plannedMinutes > 1440,
                        )
                      }
                      onClick={() => void persist(false)}
                    >
                      Save draft
                    </button>
                    <button
                      type="button"
                      disabled={
                        busy || dirty || plan.version === 0 || !draft.length
                      }
                      onClick={() => void persist(true)}
                    >
                      Approve plan
                    </button>
                  </div>
                )}
              </>
            ) : (
              !notice && <p role="status">Loading your plan…</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
