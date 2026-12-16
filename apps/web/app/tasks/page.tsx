"use client";

import type {
  ExecutionPage,
  ProjectRecord as Project,
  TaskRecord as Task,
} from "@almostflow/contracts/execution";
import { CardScroll } from "../card-scroll";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { Icon } from "../ui-icon";
import { calendarDateTime, calendarInstant } from "../calendar/local-time";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import { captureSavedEvent, type CaptureRecord } from "../workspace-dock";
import styles from "./workspace.module.css";
import taskStyles from "./tasks.module.css";
import { TaskFeed } from "./task-feed";
import {
  enqueueTask,
  queuedTasks,
  discardBlockedTask,
  syncTasks,
} from "./task-outbox";

type Filter = "all" | "open" | "completed";

class WorkspaceError extends Error {
  constructor(readonly status: number) {
    super("Workspace request failed");
  }
}

async function mutation(
  owner: string,
  path: string,
  method: string,
  body?: object,
  version?: string,
) {
  const response = await api(path, {
    method,
    headers: {
      "X-Almostflow-Account": owner,
      ...(body && { "Content-Type": "application/json" }),
      ...(version && { "If-Match": `"${version}"` }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new WorkspaceError(response.status);
}

async function list<T>(resource: string, owner: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const params: URLSearchParams = new URLSearchParams({ limit: "50" });
    if (cursor) params.set("cursor", cursor);
    const response: Response = await api(`/${resource}?${params}`, {
      headers: { "X-Almostflow-Account": owner },
    });
    if (!response.ok) throw new WorkspaceError(response.status);
    const { data }: { data: ExecutionPage<T> } = await response.json();
    items.push(...data.items);
    cursor = data.nextCursor;
  } while (cursor);
  return items;
}

export default function Workspace() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [owner, setOwner] = useState<string>();
  const [timezone, setTimezone] = useState("UTC");
  const [queued, setQueued] = useState(0);
  const [blockedSequence, setBlockedSequence] = useState<number>();
  const visibleOwner = useRef<string | undefined>(undefined);
  const taskFeed = useRef<TaskFeed | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [taskDraftId, setTaskDraftId] = useState<string>();
  const [projectDraftId, setProjectDraftId] = useState<string>();
  const taskTitle = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editingTask) taskTitle.current?.focus();
  }, [editingTask]);

  async function refresh() {
    const feed = taskFeed.current;
    if (!feed) return;
    const [nextTasks, nextProjects] = await Promise.all([
      feed.afterWrite(),
      list<Project>("projects", feed.owner),
    ]);
    if (taskFeed.current !== feed) return;
    setTasks(nextTasks);
    setProjects(nextProjects);
  }

  useEffect(() => {
    let live = true;
    void session()
      .then(async (account) => {
        if (!live) return;
        if (visibleOwner.current !== account?.id) {
          setEditingTask(null);
          setEditingProject(null);
          setTaskDraftId(undefined);
          setProjectDraftId(undefined);
          setQuery("");
          setProjectFilter("");
        }
        if (!account) {
          visibleOwner.current = undefined;
          taskFeed.current = undefined;
          setOwner(undefined);
          setQueued(0);
          setTasks([]);
          setProjects([]);
          setBlockedSequence(undefined);
          setSignedIn(false);
          return;
        }
        if (visibleOwner.current !== account.id) {
          visibleOwner.current = account.id;
          setTasks([]);
          setProjects([]);
          setQueued(0);
          setBlockedSequence(undefined);
        }
        setSignedIn(true);
        setOwner(account.id);
        setTimezone(account.timezone ?? "UTC");
        if (taskFeed.current?.owner !== account.id)
          taskFeed.current = new TaskFeed(account.id);
        const feed = taskFeed.current;
        await syncTasks(account.id).catch(() => undefined);
        const pending = await queuedTasks(account.id).catch(() => []);
        if (!live) return;
        setQueued(pending.length);
        const blocked = pending[0]?.blocked ? pending[0] : undefined;
        setBlockedSequence(blocked?.sequence);
        const [nextTasks, nextProjects] = await Promise.all([
          feed.afterWrite(),
          list<Project>("projects", feed.owner),
        ]);
        if (live) {
          setTasks(nextTasks);
          setProjects(nextProjects);
          setNotice(
            blocked
              ? "A saved offline change needs your review before syncing can continue."
              : "",
          );
        }
      })
      .catch(() => {
        if (live) setNotice("Couldn’t load your workspace. Try again.");
      })
      .finally(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, [refreshAttempt]);

  useEffect(() => {
    const reconnect = () => setRefreshAttempt((attempt) => attempt + 1);
    const captureRefresh = (event: Event) => {
      const capture = (event as CustomEvent<CaptureRecord>).detail;
      if (capture.kind === "Task" && capture.owner === visibleOwner.current)
        reconnect();
    };
    const updateVisible = () => {
      if (navigator.onLine && document.visibilityState === "visible")
        reconnect();
    };
    const interval = window.setInterval(updateVisible, 15_000);
    window.addEventListener("online", reconnect);
    window.addEventListener(captureSavedEvent, captureRefresh);
    document.addEventListener("visibilitychange", updateVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", reconnect);
      window.removeEventListener(captureSavedEvent, captureRefresh);
      document.removeEventListener("visibilitychange", updateVisible);
    };
  }, []);

  async function act(action: (expectedOwner: string) => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      const account = await session();
      if (!account || account.id !== owner) {
        setRefreshAttempt((attempt) => attempt + 1);
        return;
      }
      await action(account.id);
      await refresh().catch(() =>
        setNotice("Change saved. Refresh to see the latest workspace."),
      );
    } catch (error) {
      if (error instanceof WorkspaceError && error.status === 401)
        setSignedIn(false);
      else if (error instanceof WorkspaceError && error.status === 409) {
        await refresh().catch(() => undefined);
        setNotice(
          "This change conflicts with the saved workspace. Check the current items and try again.",
        );
        setEditingTask(null);
        setEditingProject(null);
      } else setNotice("We couldn’t save that change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function queueTask(
    entry: Omit<Parameters<typeof enqueueTask>[0], "owner">,
  ) {
    if (!owner) return false;
    setBusy(true);
    setNotice("");
    try {
      await enqueueTask({ ...entry, owner });
      const pending = await queuedTasks(owner);
      if (visibleOwner.current === owner) setQueued(pending.length);
      if (navigator.onLine) setRefreshAttempt((attempt) => attempt + 1);
      return true;
    } catch {
      setNotice("Couldn’t save the change on this device.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function discardBlocked() {
    if (
      !owner ||
      blockedSequence === undefined ||
      !window.confirm("Discard the first unsynced task change?")
    )
      return;
    try {
      await discardBlockedTask(owner, blockedSequence);
      setBlockedSequence(undefined);
      setRefreshAttempt((attempt) => attempt + 1);
    } catch {
      setNotice("Couldn’t discard the saved change.");
    }
  }

  function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const due = String(fields.get("dueAt") ?? "");
    const previous = editingTask?.dueAt ?? null;
    const dueAt =
      due && previous && calendarDateTime(new Date(previous), timezone) === due
        ? previous
        : due
          ? calendarInstant(due, timezone)
          : null;
    if (due && !dueAt) {
      setNotice("Choose a valid date and time in " + timezone + ".");
      return;
    }
    const values = {
      title: String(fields.get("title") ?? "").trim(),
      projectId: fields.get("project") || null,
      priority: fields.get("priority"),
      dueAt,
      plannedDay: String(fields.get("plannedDay") ?? "") || null,
      estimatedMinutes: fields.get("estimatedMinutes")
        ? Number(fields.get("estimatedMinutes"))
        : null,
    };
    const draftId = taskDraftId ?? crypto.randomUUID();
    if (!editingTask) {
      setTaskDraftId(draftId);
      if (!values.title) {
        setNotice("Enter a task title first.");
        return;
      }
      void queueTask({
        taskId: draftId,
        operationId: draftId,
        body: {
          id: draftId,
          title: values.title,
          projectId: String(values.projectId || "") || null,
          priority: String(values.priority ?? "NORMAL"),
          dueAt,
          plannedDay: values.plannedDay,
          estimatedMinutes: values.estimatedMinutes,
        },
      }).then((saved) => {
        if (!saved) return;
        setTaskDraftId(undefined);
        form.reset();
        if (filter === "completed") setFilter("open");
        setQuery("");
        setProjectFilter("");
      });
      return;
    }
    void act(async (owner) => {
      if (editingTask)
        await mutation(
          owner,
          `/tasks/${editingTask.id}`,
          "PATCH",
          values,
          editingTask.version,
        );
      setEditingTask(null);
      setTaskDraftId(undefined);
      form.reset();
    });
  }

  function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") ?? "").trim();
    const draftId = projectDraftId ?? crypto.randomUUID();
    if (!editingProject) setProjectDraftId(draftId);
    void act(async (owner) => {
      if (editingProject)
        await mutation(
          owner,
          `/projects/${editingProject.id}`,
          "PATCH",
          { title },
          editingProject.version,
        );
      else await mutation(owner, "/projects", "POST", { id: draftId, title });
      setEditingProject(null);
      setProjectDraftId(undefined);
      form.reset();
    });
  }

  function removeProject(project: Project) {
    if (tasks.some((task) => task.projectId === project.id)) {
      setNotice("Move or remove the tasks in this project before deleting it.");
      return;
    }
    if (!window.confirm(`Delete “${project.title}”?`)) return;
    void act((owner) =>
      mutation(
        owner,
        `/projects/${project.id}`,
        "DELETE",
        undefined,
        project.version,
      ),
    );
  }

  const search = query.trim().toLowerCase();
  const projectNames = new Map(projects.map(({ id, title }) => [id, title]));
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });
  const filtered = tasks.filter(
    (task) =>
      (filter === "all" ||
        task.status === (filter === "open" ? "OPEN" : "COMPLETED")) &&
      (!projectFilter || task.projectId === projectFilter) &&
      (!search || task.title.toLowerCase().includes(search)),
  );

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/calendar">Calendar</Link>
          <Link href="/habits">Habits</Link>
          <Link href="/focus">Focus</Link>
          <Link href="/plan">Plan</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Tasks &amp; projects</h1>
        {!ready ? (
          <p role="status">Loading your workspace…</p>
        ) : !signedIn ? (
          <p>
            <Link href="/signin">Sign in</Link> to access your tasks and
            projects.
          </p>
        ) : (
          <>
            {queued > 0 && (
              <p role="status" className={styles.muted}>
                {queued} task {queued === 1 ? "change" : "changes"} waiting to
                sync.{" "}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setRefreshAttempt((attempt) => attempt + 1)}
                >
                  Sync now
                </button>
                {blockedSequence !== undefined && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void discardBlocked()}
                  >
                    Discard blocked change
                  </button>
                )}
              </p>
            )}
            {notice && (
              <p className={styles.notice} role="alert">
                {notice}{" "}
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={busy}
                  onClick={() => setRefreshAttempt((attempt) => attempt + 1)}
                >
                  Refresh
                </button>
              </p>
            )}
            <div className={styles.grid} aria-busy={busy}>
              <section
                className={styles.card + " " + taskStyles.taskPanel}
                aria-labelledby="tasks-heading"
              >
                <div className={styles.heading}>
                  <h2 id="tasks-heading">Tasks</h2>
                  <label>
                    Show{" "}
                    <select
                      value={filter}
                      onChange={(event) =>
                        setFilter(event.target.value as Filter)
                      }
                    >
                      <option value="open">Open</option>
                      <option value="completed">Completed</option>
                      <option value="all">All</option>
                    </select>
                  </label>
                </div>
                <form
                  className={styles.form}
                  key={`${owner}:${editingTask?.id ?? "new-task"}`}
                  onSubmit={saveTask}
                >
                  <label htmlFor="task-name">
                    {editingTask ? "Edit task" : "New task"}
                  </label>
                  <input
                    id="task-name"
                    placeholder="What needs doing?"
                    ref={taskTitle}
                    name="title"
                    maxLength={200}
                    defaultValue={editingTask?.title ?? ""}
                    onChange={() => setTaskDraftId(undefined)}
                    required
                  />
                  <div className={taskStyles.options}>
                    <label>
                      Project{" "}
                      <select
                        name="project"
                        aria-label="Project"
                        defaultValue={editingTask?.projectId ?? ""}
                        onChange={() => setTaskDraftId(undefined)}
                      >
                        <option value="">No project</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Priority{" "}
                      <select
                        name="priority"
                        aria-label="Priority"
                        defaultValue={editingTask?.priority ?? "NORMAL"}
                        onChange={() => setTaskDraftId(undefined)}
                      >
                        <option value="LOW">Low</option>
                        <option value="NORMAL">Normal</option>
                        <option value="HIGH">High</option>
                      </select>
                    </label>
                    <div>
                      <label htmlFor="task-estimate">Estimate (min)</label>
                      <input
                        id="task-estimate"
                        type="number"
                        min={1}
                        max={1440}
                        name="estimatedMinutes"
                        placeholder="Optional"
                        defaultValue={editingTask?.estimatedMinutes ?? ""}
                        onChange={() => setTaskDraftId(undefined)}
                      />
                    </div>
                    <div className={taskStyles.deadline}>
                      <label htmlFor="task-due">
                        Due date and time{" "}
                        <span className={styles.muted}>· optional</span>
                      </label>
                      <input
                        id="task-due"
                        type="datetime-local"
                        name="dueAt"
                        aria-describedby="task-timezone"
                        defaultValue={
                          editingTask?.dueAt
                            ? calendarDateTime(
                                new Date(editingTask.dueAt),
                                timezone,
                              )
                            : ""
                        }
                        onChange={() => setTaskDraftId(undefined)}
                      />
                      <span id="task-timezone" className={taskStyles.timezone}>
                        {timezone}
                      </span>
                    </div>
                    <div>
                      <label htmlFor="task-planned-day">
                        Planned day · optional
                      </label>
                      <input
                        id="task-planned-day"
                        type="date"
                        min="0001-01-01"
                        name="plannedDay"
                        defaultValue={editingTask?.plannedDay ?? ""}
                        onChange={() => setTaskDraftId(undefined)}
                      />
                    </div>
                  </div>
                  <div className={styles.controls}>
                    <button
                      className={styles.primary}
                      type="submit"
                      disabled={busy}
                    >
                      {editingTask ? "Save task" : "Add task"}
                    </button>
                    {editingTask && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEditingTask(null)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
                {tasks.length > 0 && (
                  <div className={taskStyles.filters}>
                    <label className={taskStyles.search}>
                      <Icon name="search" size={17} />
                      <input
                        type="search"
                        aria-label="Search tasks"
                        placeholder="Find a task"
                        maxLength={120}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    </label>
                    {projects.length > 0 && (
                      <select
                        aria-label="Filter by project"
                        value={projectFilter}
                        onChange={(event) =>
                          setProjectFilter(event.target.value)
                        }
                      >
                        <option value="">All projects</option>
                        {projects.map(({ id, title }) => (
                          <option key={id} value={id}>
                            {title}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
                {filtered.length === 0 ? (
                  <div className={taskStyles.empty}>
                    <Icon name="tasks" size={22} />
                    <p>
                      {search || projectFilter
                        ? "No matching tasks"
                        : filter === "completed"
                          ? "No completed tasks yet"
                          : "No open tasks"}
                    </p>
                    {(search || projectFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          setProjectFilter("");
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : (
                  <CardScroll
                    kind="tasks"
                    label="task results"
                    key={filter + projectFilter}
                  >
                    <ul className={styles.list}>
                      {filtered.map((task) => (
                        <li key={task.id}>
                          <div className={taskStyles.record}>
                            <strong>{task.title}</strong>
                            <div className={taskStyles.metadata}>
                              {task.projectId &&
                                projectNames.has(task.projectId) && (
                                  <span>
                                    <Icon name="folder" size={14} />
                                    {projectNames.get(task.projectId)}
                                  </span>
                                )}
                              {task.status === "COMPLETED" && (
                                <span>Completed</span>
                              )}
                              {task.status === "OPEN" &&
                                task.priority === "HIGH" && (
                                  <span className={taskStyles.priority}>
                                    High priority
                                  </span>
                                )}
                              {task.dueAt && (
                                <span>
                                  <Icon name="calendar" size={14} />
                                  <time dateTime={task.dueAt}>
                                    {dateLabel.format(new Date(task.dueAt))}
                                  </time>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className={styles.controls}>
                            {task.status === "OPEN" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void queueTask({
                                    taskId: task.id,
                                    operationId: crypto.randomUUID(),
                                  })
                                }
                              >
                                Complete
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setEditingTask(task)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                if (window.confirm(`Delete “${task.title}”?`))
                                  void act((owner) =>
                                    mutation(
                                      owner,
                                      `/tasks/${task.id}`,
                                      "DELETE",
                                      undefined,
                                      task.version,
                                    ),
                                  );
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </CardScroll>
                )}
              </section>
              <section
                className={styles.card}
                aria-labelledby="projects-heading"
              >
                <h2 id="projects-heading">Projects</h2>
                <form
                  className={styles.form}
                  key={`${owner}:${editingProject?.id ?? "new-project"}`}
                  onSubmit={saveProject}
                >
                  <label htmlFor="project-name">
                    {editingProject ? "Edit project" : "New project"}
                  </label>
                  <input
                    id="project-name"
                    name="title"
                    maxLength={200}
                    defaultValue={editingProject?.title ?? ""}
                    onChange={() => setProjectDraftId(undefined)}
                    required
                  />
                  <div className={styles.controls}>
                    <button
                      className={styles.primary}
                      type="submit"
                      disabled={busy}
                    >
                      {editingProject ? "Save project" : "Add project"}
                    </button>
                    {editingProject && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEditingProject(null)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
                {projects.length === 0 ? (
                  <p className={styles.muted}>No projects yet.</p>
                ) : (
                  <ul className={styles.list}>
                    {projects.map((project) => (
                      <li key={project.id}>
                        <strong>{project.title}</strong>
                        <div className={styles.controls}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setEditingProject(project)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeProject(project)}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
