"use client";

import type { ExecutionPage } from "@almostflow/contracts/execution";
import type {
  GoalRecord as Goal,
  MilestoneRecord as Milestone,
} from "@almostflow/contracts/goals";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type Ready = {
  status: "ready";
  owner: string;
  goals: Goal[];
  selected?: Goal;
  milestones: Milestone[];
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
type RecordDraft = {
  title: string;
  targetDate: string | null;
  category?: string | null;
};

async function readAll<T>(path: string, owner: string, signal: AbortSignal) {
  const records: T[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "50" });
    if (cursor) query.set("cursor", cursor);
    const response = await api(path + "?" + query, {
      signal,
      headers: { "X-Almostflow-Account": owner },
    });
    if (!response.ok) throw new Error("Goal records unavailable");
    const { data }: { data: ExecutionPage<T> } = await response.json();
    records.push(...data.items);
    cursor = data.nextCursor;
  } while (cursor);
  return records;
}

function RecordForm({
  id,
  record,
  goal,
  busy,
  label,
  onSave,
  onCancel,
}: {
  id: string;
  record?: RecordDraft;
  goal?: boolean;
  busy: boolean;
  label: string;
  onSave: (draft: RecordDraft) => void;
  onCancel?: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title") ?? "").trim();
    const targetDate = String(data.get("targetDate") ?? "") || null;
    const category = String(data.get("category") ?? "").trim() || null;
    if (!title) {
      const input = event.currentTarget.elements.namedItem("title");
      if (input instanceof HTMLInputElement) {
        input.setCustomValidity("Enter a title.");
        input.reportValidity();
      }
      return;
    }
    onSave({ title, targetDate, ...(goal && { category }) });
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <label htmlFor={id + "-title"}>Title</label>
      <input
        id={id + "-title"}
        name="title"
        required
        maxLength={200}
        defaultValue={record?.title}
        disabled={busy}
        onInput={(event) => event.currentTarget.setCustomValidity("")}
      />
      {goal && (
        <>
          <label htmlFor={id + "-category"}>Category (optional)</label>
          <input
            id={id + "-category"}
            name="category"
            maxLength={80}
            defaultValue={record?.category ?? ""}
            disabled={busy}
          />
        </>
      )}
      <label htmlFor={id + "-target-date"}>Target date (optional)</label>
      <input
        id={id + "-target-date"}
        name="targetDate"
        type="date"
        defaultValue={record?.targetDate ?? ""}
        disabled={busy}
      />
      <div className={styles.controls}>
        <button type="submit" disabled={busy} className={styles.primary}>
          {label}
        </button>
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel}>
            Cancel edit
          </button>
        )}
      </div>
    </form>
  );
}

function Details({
  view,
  onSelect,
  onRefresh,
}: {
  view: Ready;
  onSelect: (id: string) => void;
  onRefresh: (notice: string, selectedId?: string) => void;
}) {
  const { owner, goals, selected, milestones } = view;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editingGoal, setEditingGoal] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<Milestone>();
  const [goalDraftId, setGoalDraftId] = useState<string>();
  const [milestoneDraftId, setMilestoneDraftId] = useState<string>();
  const path = selected ? "/goals/" + selected.id : "";

  async function write(
    endpoint: string,
    method: "POST" | "PATCH" | "DELETE",
    message: string,
    options: { body?: object; version?: string; selectedId?: string } = {},
  ) {
    const { body, version, selectedId } = options;
    setBusy(true);
    setError("");
    try {
      const response = await api(endpoint, {
        method,
        headers: {
          "X-Almostflow-Account": owner,
          ...(body && { "Content-Type": "application/json" }),
          ...(version && { "If-Match": `"${version}"` }),
        },
        body: body && JSON.stringify(body),
      });
      if (response.status === 409 || response.status === 404) {
        onRefresh(
          "This record changed. Review the latest goals and try again.",
        );
      } else if (response.status === 401) {
        onRefresh("Sign in again to manage goals.");
      } else if (!response.ok) {
        setError("Couldn’t save your change. Check the details and try again.");
      } else {
        onRefresh(message, selectedId);
      }
    } catch {
      setError("Couldn’t reach your goals. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function addGoal(draft: RecordDraft) {
    const id = goalDraftId ?? crypto.randomUUID();
    setGoalDraftId(id);
    void write("/goals", "POST", "Goal added.", {
      body: { id, ...draft },
      selectedId: id,
    });
  }

  function saveMilestone(draft: RecordDraft) {
    if (editingMilestone) {
      void write(
        path + "/milestones/" + editingMilestone.id,
        "PATCH",
        "Milestone updated.",
        {
          body: draft,
          version: editingMilestone.version,
        },
      );
    } else {
      const id = milestoneDraftId ?? crypto.randomUUID();
      setMilestoneDraftId(id);
      void write(path + "/milestones", "POST", "Milestone added.", {
        body: { id, ...draft },
      });
    }
  }

  function remove(endpoint: string, record: Goal | Milestone, label: string) {
    if (window.confirm(`Delete “${record.title}”?`))
      void write(endpoint, "DELETE", label + " deleted.", {
        version: record.version,
      });
  }

  const target = (date: string | null) =>
    date && (
      <span className={styles.muted}>
        Target <time dateTime={date}>{date}</time>
      </span>
    );

  return (
    <>
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      <div className={styles.grid} aria-busy={busy}>
        <section className={styles.card} aria-labelledby="goals-list">
          <h2 id="goals-list">Your goals</h2>
          <RecordForm
            id="goal-create"
            goal
            busy={busy}
            label="Add goal"
            onSave={addGoal}
          />
          {goals.length ? (
            <ul className={styles.list}>
              {goals.map((goal) => (
                <li key={goal.id}>
                  <div>
                    <strong>{goal.title}</strong>
                    {goal.status === "COMPLETED" && (
                      <p className={styles.muted}>Completed</p>
                    )}
                    {target(goal.targetDate)}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`View ${goal.title}`}
                    aria-pressed={selected?.id === goal.id}
                    onClick={() => {
                      if (selected?.id !== goal.id) onSelect(goal.id);
                    }}
                  >
                    {selected?.id === goal.id ? "Viewing" : "View"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No goals yet.</p>
          )}
        </section>

        {selected && (
          <section className={styles.card} aria-labelledby="selected-goal">
            <h2 id="selected-goal">{selected.title}</h2>
            {selected.category && (
              <p className={styles.muted}>{selected.category}</p>
            )}
            <p className={styles.muted}>
              {selected.completedMilestoneCount} of {selected.milestoneCount}{" "}
              milestones complete
            </p>
            <div className={styles.controls}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditingGoal((value) => !value)}
              >
                Edit goal
              </button>
              {selected.status === "OPEN" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void write(path + "/complete", "POST", "Goal completed.", {
                      version: selected.version,
                    })
                  }
                >
                  Complete goal
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(path, selected, "Goal")}
              >
                Delete goal
              </button>
            </div>
            {editingGoal && (
              <RecordForm
                id="goal-edit"
                goal
                record={selected}
                busy={busy}
                label="Save goal"
                onSave={(draft) =>
                  void write(path, "PATCH", "Goal updated.", {
                    body: draft,
                    version: selected.version,
                  })
                }
                onCancel={() => setEditingGoal(false)}
              />
            )}
            <h3>Milestones</h3>
            {milestones.length ? (
              <ol className={styles.list}>
                {milestones.map((milestone) => {
                  const address = path + "/milestones/" + milestone.id;
                  return (
                    <li key={milestone.id}>
                      <div>
                        <strong>{milestone.title}</strong>
                        {milestone.status === "COMPLETED" && (
                          <p className={styles.muted}>Completed</p>
                        )}
                        {target(milestone.targetDate)}
                      </div>
                      <div className={styles.controls}>
                        {milestone.status === "OPEN" && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Complete ${milestone.title}`}
                            onClick={() =>
                              void write(
                                address + "/complete",
                                "POST",
                                "Milestone completed.",
                                { version: milestone.version },
                              )
                            }
                          >
                            Complete
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Edit ${milestone.title}`}
                          onClick={() => setEditingMilestone(milestone)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Delete ${milestone.title}`}
                          onClick={() =>
                            remove(address, milestone, "Milestone")
                          }
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p>No milestones yet.</p>
            )}
            <RecordForm
              id="milestone"
              key={editingMilestone?.id ?? "new"}
              busy={busy}
              record={editingMilestone}
              label={editingMilestone ? "Save milestone" : "Add milestone"}
              onSave={saveMilestone}
              onCancel={
                editingMilestone && (() => setEditingMilestone(undefined))
              }
            />
          </section>
        )}
      </div>
    </>
  );
}

export default function Goals() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [wanted, setWanted] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const goals = await readAll<Goal>("/goals", account.id, signal);
        const selected = goals.find((goal) => goal.id === wanted) ?? goals[0];
        const milestones = selected
          ? await readAll<Milestone>(
              "/goals/" + selected.id + "/milestones",
              account.id,
              signal,
            )
          : [];
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            goals,
            selected,
            milestones,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [attempt, wanted]);

  function reload(message = "", selectedId?: string) {
    setNotice(message);
    setView({ status: "loading" });
    if (selectedId) setWanted(selectedId);
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/">
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Workspace">
          <Link href="/today">Today</Link>
          <Link href="/calendar">Calendar</Link>
          <Link href="/tasks">Tasks</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <div className={styles.content}>
        <h1>Goals</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading goals…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to manage goals.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your goals.</p>
            <button type="button" onClick={() => reload()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <Details
            view={view}
            onSelect={(id) => reload("", id)}
            onRefresh={reload}
          />
        )}
      </div>
    </main>
  );
}
