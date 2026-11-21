import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  completeTask,
  createTask,
  listProjects,
  listTasks,
  type NewTask,
  type Project,
  type Task,
} from "./execution";
import "./workspace.css";

const priorities: Record<Task["priority"], string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
};

function uuid() {
  // getRandomValues is available in WebViews whose app URI is not a secure context.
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
    case "connection":
      return "Couldn’t connect. Check your connection and try again.";
    case "conflict":
      return "This change conflicts with a saved record. Reload your workspace and review the task list.";
    case "not_found":
      return "This task or project is no longer available. Reload your workspace.";
    case "invalid_input":
      return "Check the task details and try again.";
    default:
      return fallback;
  }
}

function keepTask(tasks: Task[], task: Task) {
  return tasks.some(({ id }) => id === task.id)
    ? tasks.map((current) => (current.id === task.id ? task : current))
    : [task, ...tasks];
}

type WorkspaceData = { tasks: Task[]; projects: Project[] };

export function Workspace({
  owner,
  onAccount,
  onExpired,
}: {
  owner: string;
  onAccount: () => void;
  onExpired: () => void;
}) {
  const [data, setData] = useState<WorkspaceData>();
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [draft, setDraft] = useState<NewTask>();
  const [uncertain, setUncertain] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    let current = true;
    void Promise.all([listTasks(), listProjects()])
      .then(([tasks, projects]) => {
        if (current) setData({ tasks, projects });
      })
      .catch((error: unknown) => {
        if (!current) return;
        if (error === "unauthorized") onExpired();
        else
          setNotice(
            noticeFor(error, "Couldn’t load your workspace. Try again."),
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [onExpired, reload]);

  const busy = loading || saving;
  const projectNames = new Map(
    data?.projects.map(({ id, title }) => [id, title]),
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = String(fields.get("taskTitle") ?? "").trim();
    const projectId = String(fields.get("project") ?? "") || null;
    const priority = fields.get("priority") as Task["priority"];
    if (!uncertain && !title) {
      setNotice("Enter a task title.");
      return;
    }
    const payload =
      uncertain && draft ? draft : { id: uuid(), title, projectId, priority };
    setDraft(payload);
    setNotice("");
    setConfirmation("");
    setSaving(true);
    try {
      const task = await createTask(owner, payload);
      setData(
        (current) =>
          current && { ...current, tasks: keepTask(current.tasks, task) },
      );
      setDraft(undefined);
      setUncertain(false);
      setConfirmation("Task added.");
      form.reset();
    } catch (error) {
      if (error === "unauthorized") {
        onExpired();
      } else if (error === "connection" || error === "unavailable") {
        setUncertain(true);
        setNotice(
          "Couldn’t confirm the save. Retry this task with the same details.",
        );
      } else {
        setDraft(undefined);
        setUncertain(false);
        setNotice(noticeFor(error, "Couldn’t add the task. Try again."));
      }
    } finally {
      setSaving(false);
    }
  }

  async function complete(task: Task) {
    if (busy) return;
    setNotice("");
    setConfirmation("");
    setSaving(true);
    try {
      const completed = await completeTask(owner, task.id);
      setData(
        (current) =>
          current && { ...current, tasks: keepTask(current.tasks, completed) },
      );
      setConfirmation("Task completed.");
    } catch (error) {
      if (error === "unauthorized") onExpired();
      else
        setNotice(noticeFor(error, "Couldn’t complete the task. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="workspace">
      <header className="workspace-header">
        <span>almostflow.</span>
        <button type="button" disabled={busy} onClick={onAccount}>
          Account
        </button>
      </header>
      <div className="workspace-content">
        <div className="workspace-title">
          <h1 ref={heading} tabIndex={-1}>
            Tasks and projects
          </h1>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setNotice("");
              setConfirmation("");
              setLoading(true);
              setReload((value) => value + 1);
            }}
          >
            Reload workspace
          </button>
        </div>
        {loading && <p role="status">Loading your workspace…</p>}
        {notice && (
          <p className="workspace-error" role="alert">
            {notice}
          </p>
        )}
        {confirmation && <p role="status">{confirmation}</p>}
        {data && (
          <div className="workspace-columns">
            <section aria-labelledby="desktop-tasks">
              <h2 id="desktop-tasks">Tasks</h2>
              <form onSubmit={submit}>
                <fieldset disabled={busy || uncertain}>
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
                    {data.projects.map((project) => (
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
                  disabled={busy}
                >
                  {uncertain ? "Retry adding task" : "Add task"}
                </button>
              </form>
              {data.tasks.length === 0 ? (
                <p>No tasks yet.</p>
              ) : (
                <ul className="workspace-tasks">
                  {data.tasks.map((task) => (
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
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Complete ${task.title}`}
                          onClick={() => void complete(task)}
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
              {data.projects.length === 0 ? (
                <p>No projects yet.</p>
              ) : (
                <ul className="workspace-projects">
                  {data.projects.map((project) => (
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
