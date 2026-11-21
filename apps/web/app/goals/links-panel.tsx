"use client";

import type {
  ProjectRecord,
  TaskRecord,
} from "@almostflow/contracts/execution";
import type {
  GoalLinkRecord,
  GoalLinkProgressRecord,
} from "@almostflow/contracts/goals";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import { readAll } from "../execution-pages";

type Kind = GoalLinkRecord["kind"];
type Choice = { id: string; title: string };

export function GoalLinks({
  owner,
  goalId,
}: {
  owner: string;
  goalId: string;
}) {
  const [progress, setProgress] = useState<GoalLinkProgressRecord>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [choices, setChoices] = useState<Choice[]>();
  const [choiceError, setChoiceError] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("TASK");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [writeError, setWriteError] = useState("");
  const [draft, setDraft] = useState<{
    kind: Kind;
    recordId: string;
    id: string;
  }>();
  const path = "/goals/" + goalId + "/links";

  useEffect(() => {
    const controller = new AbortController();
    void api(path, {
      signal: controller.signal,
      headers: { "X-Almostflow-Account": owner },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Linked progress unavailable");
        const { data }: { data: GoalLinkProgressRecord } =
          await response.json();
        if (!controller.signal.aborted) {
          setProgress(data);
          setLoadError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => controller.abort();
  }, [path, owner, attempt]);

  useEffect(() => {
    if (!editorOpen) return;
    const controller = new AbortController();
    void readAll<ProjectRecord | TaskRecord>(
      kind === "TASK" ? "/tasks" : "/projects",
      owner,
      controller.signal,
    )
      .then((records) => {
        if (!controller.signal.aborted) setChoices(records);
      })
      .catch(() => {
        if (!controller.signal.aborted) setChoiceError(true);
      });
    return () => controller.abort();
  }, [editorOpen, kind, owner, attempt]);

  function changeKind(value: Kind) {
    setKind(value);
    setChoices(undefined);
    setChoiceError(false);
    setWriteError("");
  }

  function toggleEditor() {
    setEditorOpen((open) => !open);
    setChoices(undefined);
    setChoiceError(false);
    setWriteError("");
  }

  async function write(link: GoalLinkRecord | null, body?: object) {
    setBusy(true);
    setWriteError("");
    setMessage("");
    try {
      const response = await api(link ? path + "/" + link.id : path, {
        method: link ? "DELETE" : "POST",
        headers: {
          "X-Almostflow-Account": owner,
          ...(body && { "Content-Type": "application/json" }),
          ...(link && { "If-Match": `"${link.version}"` }),
        },
        body: body && JSON.stringify(body),
      });
      if (!response.ok) {
        if (response.status === 409 || response.status === 404) {
          setWriteError(
            "This link or record changed. Review the latest progress and try again.",
          );
          setAttempt((current) => current + 1);
        } else {
          setWriteError("Couldn’t save the link. Try again.");
        }
        return;
      }
      setMessage(link ? "Link removed." : "Link added.");
      setDraft(undefined);
      setEditorOpen(false);
      setAttempt((current) => current + 1);
    } catch {
      setWriteError("Couldn’t reach linked progress. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const recordId = String(
      new FormData(event.currentTarget).get("record") ?? "",
    );
    if (!recordId) return;
    const id =
      draft?.kind === kind && draft.recordId === recordId
        ? draft.id
        : crypto.randomUUID();
    const requested = { id, kind, recordId };
    setDraft(requested);
    void write(null, requested);
  }

  const linked = new Set(
    progress?.items
      .filter((item) => item.kind === kind)
      .map((item) => item.recordId),
  );
  const available = choices?.filter(({ id }) => !linked.has(id));

  return (
    <section aria-labelledby="goal-links-heading" aria-busy={busy}>
      <h3 id="goal-links-heading">Linked progress</h3>
      {loadError ? (
        <p className={styles.notice} role="alert">
          Couldn’t load linked progress.{" "}
          <button
            type="button"
            onClick={() => setAttempt((current) => current + 1)}
          >
            Try again
          </button>
        </p>
      ) : !progress ? (
        <p role="status">Loading linked progress…</p>
      ) : (
        <>
          <p className={styles.muted}>
            {progress.completedTaskCount} of {progress.taskCount} linked tasks
            complete
          </p>
          {progress.items.length > 0 && (
            <ul className={styles.list}>
              {progress.items.map((item) => {
                const label = item.kind === "TASK" ? "Task" : "Project";
                return (
                  <li key={item.id}>
                    <span>
                      {item.title
                        ? item.title + " · " + label
                        : "Unavailable " + label.toLowerCase()}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={
                        "Remove link to " + (item.title ?? label.toLowerCase())
                      }
                      onClick={() => {
                        if (window.confirm("Remove this link from the goal?"))
                          void write(item);
                      }}
                    >
                      Remove link
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {message && <p role="status">{message}</p>}
          {writeError && (
            <p role="alert" className={styles.notice}>
              {writeError}
            </p>
          )}
          <button
            type="button"
            onClick={toggleEditor}
            disabled={busy}
            aria-expanded={editorOpen}
          >
            {editorOpen ? "Close link form" : "Add link"}
          </button>
          {editorOpen && (
            <form className={styles.form} onSubmit={add}>
              <label htmlFor="goal-link-kind">Link type</label>
              <select
                id="goal-link-kind"
                value={kind}
                disabled={busy}
                onChange={(event) => changeKind(event.target.value as Kind)}
              >
                <option value="TASK">Task</option>
                <option value="PROJECT">Project</option>
              </select>
              {choiceError ? (
                <p role="alert">
                  Couldn’t load records.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setChoiceError(false);
                      setAttempt((current) => current + 1);
                    }}
                  >
                    Try again
                  </button>
                </p>
              ) : !available ? (
                <p role="status">Loading choices…</p>
              ) : available.length > 0 ? (
                <>
                  <label htmlFor="goal-link-record">
                    {kind === "TASK" ? "Task" : "Project"} to link
                  </label>
                  <select
                    key={kind}
                    id="goal-link-record"
                    name="record"
                    required
                    disabled={busy}
                  >
                    <option value="">Select a record</option>
                    {available.map(({ id, title }) => (
                      <option key={id} value={id}>
                        {title}
                      </option>
                    ))}
                  </select>
                  <button
                    className={styles.primary}
                    type="submit"
                    disabled={busy}
                  >
                    Save link
                  </button>
                </>
              ) : (
                <p>
                  No available {kind === "TASK" ? "tasks" : "projects"} to link.
                </p>
              )}
            </form>
          )}
        </>
      )}
    </section>
  );
}
