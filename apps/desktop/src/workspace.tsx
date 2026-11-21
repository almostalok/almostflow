import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Task, TaskMutation } from "./execution";
import { useTaskOutbox } from "./task-outbox";
import "./workspace.css";

const priorities: Record<Task["priority"], string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
};

function taskId() {
  // Web Crypto random values also work in WebViews that use a custom app URI.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function noticeFor(error: unknown, fallback: string): string {
  switch (error) {
    case "conflict":
      return "The task conflicts with a saved record.";
    case "forbidden":
      return "This account no longer has permission to make that change.";
    case "not_found":
      return "The task or project is no longer available.";
    case "invalid_input":
      return "Check the task details and try again.";
    case "outbox_storage":
    case "secure_storage":
      return "Couldn’t access your local task storage. Try again.";
    default:
      return fallback;
  }
}

export function Workspace({
  owner,
  onAccount,
  onExpired,
}: {
  owner: string;
  onAccount: () => void;
  onExpired: () => void;
}) {
  const {
    ready,
    syncing,
    disconnected,
    syncError,
    projects,
    pending,
    tasks,
    refresh,
    enqueue,
    discard,
  } = useTaskOutbox(owner, onExpired);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const projectNames = new Map(projects.map(({ id, title }) => [id, title]));
  const blocked = pending[0]?.rejection ? pending[0] : null;
  const unsyncedCreates = new Set(
    pending.flatMap(({ mutation }) =>
      mutation.kind === "create" ? [mutation.task.id] : [],
    ),
  );

  async function change(action: () => Promise<void>, message: string) {
    if (!ready || saving) return;
    setNotice("");
    setConfirmation("");
    setSaving(true);
    try {
      await action();
      setConfirmation(message);
    } catch (error) {
      if (error === "unauthorized" || error === "account_changed") onExpired();
      else
        setNotice(
          noticeFor(error, "Couldn’t save the task change. Try again."),
        );
    } finally {
      setSaving(false);
    }
  }

  function save(mutation: TaskMutation, done?: () => void) {
    return change(async () => {
      await enqueue(mutation);
      done?.();
    }, "Change saved on this device.");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = String(fields.get("taskTitle") ?? "").trim();
    if (!title) {
      setNotice("Enter a task title.");
      return;
    }
    const task = {
      id: taskId(),
      title,
      projectId: String(fields.get("project") ?? "") || null,
      priority: fields.get("priority") as Task["priority"],
    };
    void save({ kind: "create", task }, () => form.reset());
  }

  return (
    <main className="workspace">
      <header className="workspace-header">
        <span>almostflow.</span>
        <button type="button" disabled={saving} onClick={onAccount}>
          Account
        </button>
      </header>
      <div className="workspace-content">
        <div className="workspace-title">
          <h1 ref={heading} tabIndex={-1}>
            Tasks and projects
          </h1>
          <button type="button" disabled={syncing || saving} onClick={refresh}>
            Refresh and sync
          </button>
        </div>
        {syncing && <p role="status">Syncing your workspace…</p>}
        {disconnected && (
          <p role="status">
            Connection unavailable. Changes you save stay on this device until
            they sync.
          </p>
        )}
        {pending.length > 0 && (
          <p role="status">
            {pending.length} {pending.length === 1 ? "change" : "changes"}{" "}
            waiting to sync.
          </p>
        )}
        {syncError && (
          <p className="workspace-error" role="alert">
            {syncError}
          </p>
        )}
        {blocked && (
          <div className="workspace-error">
            <p role="alert">
              {blocked.mutation.kind === "create"
                ? `Couldn’t add “${blocked.mutation.task.title}”.`
                : "Couldn’t complete a task."}{" "}
              {noticeFor(blocked.rejection, "The server rejected this change.")}{" "}
              Discard this change to sync later changes.
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void change(
                  () => discard(blocked.sequence),
                  "Rejected change discarded.",
                )
              }
            >
              Discard rejected change
            </button>
          </div>
        )}
        {notice && (
          <p className="workspace-error" role="alert">
            {notice}
          </p>
        )}
        {confirmation && <p role="status">{confirmation}</p>}
        {ready && (
          <div className="workspace-columns">
            <section aria-labelledby="desktop-tasks">
              <h2 id="desktop-tasks">Tasks</h2>
              <form onSubmit={submit}>
                <fieldset disabled={saving}>
                  <legend>Add a task</legend>
                  <label htmlFor="taskTitle">Task title</label>
                  <input
                    id="taskTitle"
                    name="taskTitle"
                    required
                    maxLength={200}
                  />
                  <label htmlFor="project">Project</label>
                  <select id="project" name="project">
                    <option value="">No project</option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="priority">Priority</label>
                  <select id="priority" name="priority" defaultValue="NORMAL">
                    {Object.entries(priorities).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </fieldset>
                <button
                  className="workspace-primary"
                  type="submit"
                  disabled={saving}
                >
                  Add task
                </button>
              </form>
              {tasks.length === 0 ? (
                <p>No tasks to show.</p>
              ) : (
                <ul className="workspace-tasks">
                  {tasks.map((task) => (
                    <li key={task.id}>
                      <div>
                        <strong>{task.title}</strong>
                        <span>
                          {priorities[task.priority]} priority
                          {task.projectId && projectNames.has(task.projectId)
                            ? ` · ${projectNames.get(task.projectId)}`
                            : ""}
                        </span>
                      </div>
                      {task.status === "COMPLETED" ? (
                        <span>Completed</span>
                      ) : unsyncedCreates.has(task.id) ? (
                        <span>Waiting to sync</span>
                      ) : (
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={`Complete ${task.title}`}
                          onClick={() =>
                            void save({ kind: "complete", id: task.id })
                          }
                        >
                          Complete
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="desktop-projects">
              <h2 id="desktop-projects">Projects</h2>
              {projects.length === 0 ? (
                <p>No projects to show.</p>
              ) : (
                <ul className="workspace-projects">
                  {projects.map((project) => (
                    <li key={project.id}>{project.title}</li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
