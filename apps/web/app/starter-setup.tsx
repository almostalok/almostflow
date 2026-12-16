"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  calendarDay,
  shiftCalendarDay,
  starterHabits,
  starterRequest,
} from "@almostflow/contracts/planner";
import { session } from "./identity-api";
import { plannerRequest, PlannerError } from "./planner-client";
import { Icon } from "./ui-icon";
import styles from "./identity.module.css";

export function SetupProgress({ step }: { step: 1 | 2 }) {
  return (
    <div className={styles.progress}>
      <p className={styles.hint}>
        0{step} / 02 · {step === 1 ? "Profile" : "First plan"}
      </p>
      <span className={styles.progressTrack} aria-hidden="true">
        {[1, 2].map((item) => (
          <i key={item} data-filled={item <= step} />
        ))}
      </span>
    </div>
  );
}

export function StarterSetup({
  owner,
  timezone,
  onBack,
  onDone,
  onExpired,
}: {
  owner: string;
  timezone: string;
  onBack: () => void;
  onDone: (destination?: string) => void;
  onExpired: () => void;
}) {
  const [kind, setKind] = useState<"task" | "habit">("task");
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [time, setTime] = useState("07:00");
  const [tomorrow, setTomorrow] = useState(
    () =>
      Number(
        new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          hourCycle: "h23",
          timeZone: timezone,
        }).format(new Date()),
      ) >= 19,
  );
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const draft = useRef<{ key: string; id: string }>(undefined);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (!(kind === "task" ? title : name).trim()) {
      setNotice(kind === "task" ? "Enter a task name." : "Enter a habit name.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setNotice("");
    try {
      if ((await session())?.id !== owner) {
        onExpired();
        return;
      }
      const { path, body } = starterRequest(
        kind === "task" ? { kind, title, tomorrow } : { kind, name, time },
        timezone,
      );
      const key = JSON.stringify([path, body]);
      if (draft.current?.key !== key)
        draft.current = { key, id: crypto.randomUUID() };
      await plannerRequest(owner, path, {
        method: "POST",
        body: { ...body, id: draft.current.id },
      });
      onDone(kind === "task" && tomorrow ? "/today?todo=upcoming" : undefined);
    } catch (error) {
      if (error instanceof PlannerError && error.status === 401) onExpired();
      else
        setNotice("Couldn’t save your " + kind + ". Your draft is still here.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      className={styles.form}
      onSubmit={(event) => void save(event)}
      aria-busy={busy}
    >
      <fieldset className={styles.choices} disabled={busy}>
        <legend className={styles.srOnly}>Start with</legend>
        {(
          [
            ["task", "tasks", "Plan a task", "Once"],
            ["habit", "calendar", "Schedule a habit", "Daily"],
          ] as const
        ).map(([value, icon, heading, detail]) => (
          <label key={value} className={styles.choice}>
            <input
              type="radio"
              name="starter-kind"
              value={value}
              checked={kind === value}
              onChange={() => {
                setKind(value);
                setNotice("");
              }}
            />
            <Icon size={18} name={kind === value ? "check" : icon} />
            <span>
              <strong>{heading}</strong>
              <small>{detail}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {kind === "task" ? (
        <>
          <label htmlFor="starter-title">Task name</label>
          <input
            id="starter-title"
            placeholder="e.g. Draft the first video script"
            required
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={busy}
          />
          <div
            className={styles.presets}
            role="group"
            aria-label="Task suggestions"
          >
            {["Draft a post", "Record a video", "Review my goals"].map(
              (task) => (
                <button
                  type="button"
                  key={task}
                  disabled={busy}
                  className={styles.preset}
                  aria-pressed={title === task}
                  onClick={() => setTitle(task)}
                >
                  {task}
                </button>
              ),
            )}
          </div>
          <label htmlFor="starter-day">Planned for</label>
          <select
            id="starter-day"
            value={tomorrow ? "tomorrow" : "today"}
            onChange={(event) => setTomorrow(event.target.value === "tomorrow")}
            disabled={busy}
          >
            {["today", "tomorrow"].map((value, index) => {
              const day = new Date(
                shiftCalendarDay(calendarDay(new Date(), timezone), index) +
                  "T12:00:00Z",
              );
              return (
                <option key={value} value={value}>
                  {index ? "Tomorrow" : "Today"} ·{" "}
                  {day.toLocaleDateString("en", {
                    timeZone: "UTC",
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </option>
              );
            })}
          </select>
        </>
      ) : (
        <>
          <label htmlFor="starter-name">Habit name</label>
          <input
            id="starter-name"
            placeholder="e.g. Read for 10 minutes"
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
          <div
            className={styles.presets}
            role="group"
            aria-label="Habit suggestions"
          >
            {starterHabits.map((habit) => (
              <button
                type="button"
                key={habit.name}
                aria-pressed={name === habit.name && time === habit.time}
                disabled={busy}
                className={styles.preset}
                onClick={() => {
                  setName(habit.name);
                  setTime(habit.time);
                }}
              >
                {habit.name}
              </button>
            ))}
          </div>
          <label htmlFor="starter-time">Daily time</label>
          <input
            id="starter-time"
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            required
            disabled={busy}
          />
        </>
      )}
      {notice && (
        <p className={styles.notice} role="alert">
          {notice}
        </p>
      )}
      <button type="submit" className={styles.primary} disabled={busy}>
        {busy
          ? "Saving…"
          : kind === "task"
            ? "Add task and continue"
            : "Add habit and continue"}
      </button>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.toggle}
          onClick={onBack}
          disabled={busy}
        >
          Back
        </button>
        <button
          type="button"
          className={styles.toggle}
          onClick={() => onDone()}
          disabled={busy}
        >
          Skip for now
        </button>
      </div>
    </form>
  );
}
