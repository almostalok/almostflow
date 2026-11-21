"use client";

import type {
  ExecutionPage,
  ProjectRecord as Project,
  TaskRecord as Task,
} from "@almostflow/contracts/execution";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "./workspace.module.css";

type Filter = "all" | "open" | "completed";

class WorkspaceError extends Error {
  constructor(readonly status: number) {
    super("Workspace request failed");
  }
}

async function mutation(
  path: string,
  method: string,
  body?: object,
  version?: string,
) {
  const response = await api(path, {
    method,
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(version && { "If-Match": `"${version}"` }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new WorkspaceError(response.status);
}

async function list<T>(resource: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const params: URLSearchParams = new URLSearchParams({ limit: "50" });
    if (cursor) params.set("cursor", cursor);
    const response: Response = await api(`/${resource}?${params}`);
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
  const [signedIn, setSignedIn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [taskDraftId, setTaskDraftId] = useState<string>();
  const [projectDraftId, setProjectDraftId] = useState<string>();

  async function refresh() {
    const [nextTasks, nextProjects] = await Promise.all([
      list<Task>("tasks"),
      list<Project>("projects"),
    ]);
    setTasks(nextTasks);
    setProjects(nextProjects);
  }

  useEffect(() => {
    let live = true;
    void session()
      .then(async (account) => {
        if (!live) return;
        if (!account) {
          setSignedIn(false);
          return;
        }
        const [nextTasks, nextProjects] = await Promise.all([
          list<Task>("tasks"),
          list<Project>("projects"),
        ]);
        if (live) {
          setTasks(nextTasks);
          setProjects(nextProjects);
          setNotice("");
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

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      if (!(await session())) {
        setSignedIn(false);
        return;
      }
      await action();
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

  function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const values = {
      title: String(fields.get("title") ?? "").trim(),
      projectId: fields.get("project") || null,
      priority: fields.get("priority"),
    };
    const draftId = taskDraftId ?? crypto.randomUUID();
    if (!editingTask) setTaskDraftId(draftId);
    void act(async () => {
      if (editingTask)
        await mutation(
          `/tasks/${editingTask.id}`,
          "PATCH",
          values,
          editingTask.version,
        );
      else await mutation("/tasks", "POST", { ...values, id: draftId });
      setEditingTask(null);
      setTaskDraftId(undefined);
      form.reset();
      if (filter === "completed" && !editingTask) setFilter("open");
    });
  }

  function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") ?? "").trim();
    const draftId = projectDraftId ?? crypto.randomUUID();
    if (!editingProject) setProjectDraftId(draftId);
    void act(async () => {
      if (editingProject)
        await mutation(
          `/projects/${editingProject.id}`,
          "PATCH",
          { title },
          editingProject.version,
        );
      else await mutation("/projects", "POST", { id: draftId, title });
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
    void act(() =>
      mutation(`/projects/${project.id}`, "DELETE", undefined, project.version),
    );
  }

  const filtered = tasks.filter(
    (task) =>
      filter === "all" ||
      (filter === "open"
        ? task.status === "OPEN"
        : task.status === "COMPLETED"),
  );

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark}>
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Workspace">
          <Link href="/habits">Habits</Link>
          <Link href="/focus">Focus</Link>
          <Link href="/plan">Plan</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <div className={styles.content}>
        <h1>Your workspace</h1>
        {!ready ? (
          <p role="status">Loading your workspace…</p>
        ) : !signedIn ? (
          <p>
            <Link href="/signin">Sign in</Link> to access your tasks and
            projects.
          </p>
        ) : (
          <>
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
              <section className={styles.card} aria-labelledby="tasks-heading">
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
                  key={editingTask?.id ?? "new-task"}
                  onSubmit={saveTask}
                >
                  <label htmlFor="task-name">
                    {editingTask ? "Edit task" : "New task"}
                  </label>
                  <input
                    id="task-name"
                    name="title"
                    maxLength={200}
                    defaultValue={editingTask?.title ?? ""}
                    onChange={() => setTaskDraftId(undefined)}
                    required
                  />
                  <div className={styles.controls}>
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
                {filtered.length === 0 ? (
                  <p className={styles.muted}>
                    No {filter === "all" ? "" : filter + " "}tasks.
                  </p>
                ) : (
                  <ul className={styles.list}>
                    {filtered.map((task) => (
                      <li key={task.id}>
                        <div>
                          <strong>{task.title}</strong>{" "}
                          <span className={styles.muted}>
                            {task.status === "COMPLETED"
                              ? "Completed"
                              : task.priority === "HIGH"
                                ? "High priority"
                                : ""}
                          </span>
                        </div>
                        <div className={styles.controls}>
                          {task.status === "OPEN" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  mutation(
                                    `/tasks/${task.id}/complete`,
                                    "POST",
                                  ),
                                )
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
                                void act(() =>
                                  mutation(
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
                )}
              </section>
              <section
                className={styles.card}
                aria-labelledby="projects-heading"
              >
                <h2 id="projects-heading">Projects</h2>
                <form
                  className={styles.form}
                  key={editingProject?.id ?? "new-project"}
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
