"use client";

import type {
  GoalRecord as Goal,
  MilestoneRecord as Milestone,
} from "@almostflow/contracts/goals";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import { GoalLinks } from "./links-panel";
import { readAll } from "../execution-pages";
import { PlannerDialog } from "../planner-dialog";
import { Icon } from "../ui-icon";
import ui from "../planner.module.css";
import goalsUi from "./goals.module.css";

const horizons = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  YEARLY: "Yearly",
} as const;
type Horizon = keyof typeof horizons;
const nextHorizon = {
  WEEKLY: "MONTHLY",
  MONTHLY: "YEARLY",
  YEARLY: undefined,
} as const;

type Ready = {
  status: "ready";
  owner: string;
  goals: Goal[];
  allGoals: Goal[];
  selected?: Goal;
  milestones: Milestone[];
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
type RecordDraft = {
  title: string;
  targetDate: string | null;
  category?: string | null;
  horizon?: Horizon;
  parentGoalId?: string | null;
};

function RecordForm({
  id,
  record,
  goal,
  busy,
  label,
  onSave,
  onCancel,
  suggested = "MONTHLY",
  allGoals = [],
}: {
  id: string;
  record?: RecordDraft;
  goal?: boolean;
  busy: boolean;
  label: string;
  onSave: (draft: RecordDraft) => void;
  onCancel?: () => void;
  suggested?: Horizon;
  allGoals?: Goal[];
}) {
  const [period, setPeriod] = useState(record?.horizon ?? suggested);
  const [parent, setParent] = useState(record?.parentGoalId ?? "");
  const choices = allGoals.filter(
    (goal) => (goal.horizon ?? "MONTHLY") === nextHorizon[period],
  );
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
    const horizon = data.get("horizon") as Horizon;
    onSave({
      title,
      targetDate,
      ...(goal && { category, horizon, parentGoalId: parent || null }),
    });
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
          <label htmlFor={id + "-horizon"}>Goal period</label>
          <select
            id={id + "-horizon"}
            name="horizon"
            value={period}
            onChange={(event) => {
              setPeriod(event.target.value as Horizon);
              setParent("");
            }}
            disabled={busy}
          >
            {Object.entries(horizons).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          {nextHorizon[period] && (
            <label>
              Parent goal
              <select
                value={parent}
                onChange={(event) => setParent(event.target.value)}
                disabled={busy}
              >
                <option value="">No parent goal</option>
                {choices.map((goal) => (
                  <option value={goal.id} key={goal.id}>
                    {goal.title}
                  </option>
                ))}
              </select>
            </label>
          )}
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
      <label htmlFor={id + "-target-date"}>
        {goal ? "Deadline (required)" : "Target date (optional)"}
      </label>
      <input
        id={id + "-target-date"}
        name="targetDate"
        required={goal}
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
  creating,
  onCloseCreate,
  horizon,
}: {
  view: Ready;
  onSelect: (goal: Goal) => void;
  onRefresh: (notice: string, selectedId?: string) => void;
  creating: boolean;
  onCloseCreate: () => void;
  horizon: Horizon;
}) {
  const { owner, goals, allGoals, selected, milestones } = view;
  const parent = allGoals.find((goal) => goal.id === selected?.parentGoalId);
  const children = selected
    ? allGoals.filter((goal) => goal.parentGoalId === selected.id)
    : [];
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

  return (
    <>
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      {creating && (
        <PlannerDialog title="New goal" onClose={onCloseCreate} wide={false}>
          {error && <p role="alert">{error}</p>}
          <RecordForm
            id="goal-create"
            goal
            suggested={horizon}
            allGoals={allGoals}
            busy={busy}
            label="Add goal"
            onSave={addGoal}
          />
        </PlannerDialog>
      )}
      <div className={goalsUi.workspace} aria-busy={busy}>
        <section className={styles.card} aria-labelledby="goals-list">
          <h2 id="goals-list" className={ui.visuallyHidden}>
            Your goals
          </h2>
          {goals.length ? (
            <ul className={goalsUi.list}>
              {goals.map((goal) => (
                <li key={goal.id}>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`View ${goal.title} · ${goal.targetDate ?? "Set a deadline"}`}
                    aria-pressed={selected?.id === goal.id}
                    onClick={() => {
                      if (selected?.id !== goal.id) onSelect(goal);
                    }}
                  >
                    <span>
                      <strong>{goal.title}</strong>
                      <small>
                        {goal.targetDate
                          ? " · " + goal.targetDate
                          : " · Set a deadline"}
                      </small>
                      <progress
                        aria-label={goal.title + " progress"}
                        max={Math.max(1, goal.milestoneCount)}
                        value={
                          goal.status === "COMPLETED"
                            ? Math.max(1, goal.milestoneCount)
                            : goal.completedMilestoneCount
                        }
                      />
                    </span>
                    <Icon name="next" size={20} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No goals yet.</p>
          )}
        </section>

        {selected && (
          <section
            className={styles.card + " " + goalsUi.detail}
            aria-labelledby="selected-goal"
          >
            <h2 id="selected-goal">{selected.title}</h2>
            {selected.category && (
              <p className={styles.muted}>{selected.category}</p>
            )}
            {selected.targetDate && (
              <p className={styles.muted}>
                <time dateTime={selected.targetDate}>
                  {new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  }).format(new Date(selected.targetDate + "T00:00:00Z"))}
                </time>
              </p>
            )}
            {parent && (
              <button
                className={goalsUi.parent}
                type="button"
                onClick={() => onSelect(parent)}
              >
                {horizons[parent.horizon ?? "MONTHLY"]} goal · {parent.title}
              </button>
            )}
            <p className={styles.muted}>
              {selected.completedMilestoneCount} of {selected.milestoneCount}{" "}
              milestones complete
            </p>
            <progress
              aria-label="Milestone progress"
              value={selected.completedMilestoneCount}
              max={Math.max(1, selected.milestoneCount)}
            />
            <details className={goalsUi.manage}>
              <summary>Manage goal</summary>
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
                      void write(
                        path + "/complete",
                        "POST",
                        "Goal completed.",
                        {
                          version: selected.version,
                        },
                      )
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
            </details>
            {editingGoal && (
              <RecordForm
                id="goal-edit"
                goal
                record={selected}
                allGoals={allGoals}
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
            {milestones.length ? (
              <ol className={goalsUi.milestones} aria-label="Milestones">
                {milestones.map((milestone) => {
                  const address = path + "/milestones/" + milestone.id;
                  return (
                    <li key={milestone.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={milestone.status === "COMPLETED"}
                          disabled={busy || milestone.status === "COMPLETED"}
                          onChange={() =>
                            void write(
                              address + "/complete",
                              "POST",
                              "Milestone completed.",
                              { version: milestone.version },
                            )
                          }
                        />
                        {milestone.title}
                      </label>
                      <details className={goalsUi.milestoneActions}>
                        <summary aria-label={"Actions for " + milestone.title}>
                          ⋯
                        </summary>
                        <div className={styles.controls}>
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
                      </details>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p>No milestones yet.</p>
            )}
            {!!children.length && (
              <section className={goalsUi.linked} aria-label="Linked goals">
                <h3>
                  Linked {selected.horizon === "YEARLY" ? "monthly" : "weekly"}{" "}
                  goals
                </h3>
                {children.map((goal) => (
                  <button
                    type="button"
                    className={ui.quiet}
                    key={goal.id}
                    onClick={() => onSelect(goal)}
                  >
                    <Icon name="calendar" size={20} />
                    {goal.title}
                    <Icon name="next" size={17} />
                  </button>
                ))}
              </section>
            )}
            <details
              className={goalsUi.manage}
              open={!!editingMilestone || undefined}
            >
              <summary>
                {editingMilestone ? "Edit milestone" : "Add milestone"}
              </summary>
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
            </details>
            <details className={goalsUi.manage}>
              <summary>Linked progress</summary>
              <GoalLinks owner={owner} goalId={selected.id} />
            </details>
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
  const [horizon, setHorizon] = useState<Horizon>("MONTHLY");
  const [creating, setCreating] = useState(false);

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
        const allGoals = await readAll<Goal>("/goals", account.id, signal);
        const goals = allGoals.filter(
          (goal) => (goal.horizon ?? "MONTHLY") === horizon,
        );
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
            allGoals,
            selected,
            milestones,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [attempt, wanted, horizon]);

  function reload(message = "", selectedId?: string) {
    setNotice(message);
    setCreating(false);
    setView({ status: "loading" });
    if (selectedId) setWanted(selectedId);
    setAttempt((current) => current + 1);
  }

  return (
    <main className={ui.shell}>
      <WorkspaceHeader quiet />
      <div className={ui.content} id="workspace-content" tabIndex={-1}>
        <div className={goalsUi.goalHeading}>
          <h1 className={ui.pageTitle}>Goals</h1>
          {view.status === "ready" && (
            <button
              type="button"
              className={ui.coral}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setCreating(true);
              }}
            >
              <Icon name="add" size={19} /> New goal
            </button>
          )}
        </div>
        <div
          className={ui.segmented + " " + goalsUi.tabs}
          role="group"
          aria-label="Goal period"
        >
          {Object.entries(horizons).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === horizon}
              onClick={() => {
                setHorizon(value as Horizon);
                setWanted(undefined);
              }}
            >
              {label}
            </button>
          ))}
        </div>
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
            onSelect={(goal) => {
              setHorizon(goal.horizon ?? "MONTHLY");
              reload("", goal.id);
            }}
            onRefresh={reload}
            creating={creating}
            onCloseCreate={() => setCreating(false)}
            horizon={horizon}
          />
        )}
      </div>
    </main>
  );
}
