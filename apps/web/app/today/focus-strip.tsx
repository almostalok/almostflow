"use client";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import type {
  CalendarDayRecord,
  TaskRecord,
} from "@almostflow/contracts/execution";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import s from "./day.module.css";

type Session = {
  id: string;
  taskId: string | null;
  endedAt: string | null;
  targetMinutes?: number;
  pausedAt?: string | null;
};
export function FocusCard({
  owner,
  task,
  events,
  now,
  revision,
  onAdd,
  onSwitch,
  canSwitch,
}: {
  owner: string;
  task?: TaskRecord;
  events?: CalendarDayRecord["items"];
  now: number;
  revision: number;
  onAdd: () => void;
  onSwitch: () => void;
  canSwitch: boolean;
}) {
  const router = useRouter();
  const [duration, setDuration] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<Session>();
  const [error, setError] = useState("");
  const draft = useRef<{ id: string; taskId?: string; targetMinutes: number }>(
    undefined,
  );
  useEffect(() => {
    const controller = new AbortController();
    void plannerRequest<Session[]>(owner, "/focus-sessions", {
      signal: controller.signal,
    })
      .then((sessions) => {
        if (!controller.signal.aborted)
          setActive(sessions.find((s) => !s.endedAt));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [owner, revision]);
  const booking = events
    ?.filter((e) => !e.completed && Date.parse(e.endsAt) > now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  const free = booking
    ? Math.max(0, Math.floor((Date.parse(booking.startsAt) - now) / 60000))
    : undefined;
  const minutes =
    duration ??
    (task?.estimatedMinutes &&
    [15, 25, 30, 45, 60, 90].includes(task.estimatedMinutes)
      ? task.estimatedMinutes
      : 25);
  const overlap = free !== undefined && free < minutes;
  async function start() {
    if (active) {
      router.push("/focus");
      return;
    }
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const existing = await plannerRequest<Session[]>(
        owner,
        "/focus-sessions",
      );
      if (!existing.some((s) => !s.endedAt)) {
        if (
          draft.current?.taskId !== task?.id ||
          draft.current?.targetMinutes !== minutes
        )
          draft.current = {
            id: crypto.randomUUID(),
            taskId: task?.id,
            targetMinutes: minutes,
          };
        await plannerRequest(owner, "/focus-sessions", {
          method: "POST",
          body: draft.current,
        });
      }
      router.push("/focus");
    } catch {
      setError("Couldn’t start focus. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  const subject = active && active.taskId !== task?.id ? undefined : task;
  return (
    <section className={s.hero} aria-label="Focus mode">
      <div className={s.kicker}>
        <Icon name="target" size={16} />
        {active
          ? active.pausedAt
            ? "Focus paused"
            : "In focus"
          : "Current focus"}
      </div>
      <motion.h2
        key={subject?.id ?? "empty"}
        initial={{ y: 5 }}
        animate={{ y: 0 }}
        transition={{ duration: 0.2 }}
      >
        {subject?.title ?? (active ? "Focus session" : "What matters most?")}
      </motion.h2>
      <p>
        {active
          ? "Your session is waiting for you."
          : !events
            ? "Calendar availability unknown."
            : booking
              ? free === 0
                ? "In progress · " + booking.title
                : overlap
                  ? "Only " + free + " min before " + booking.title
                  : free !== undefined && free < 120
                    ? (free >= 60
                        ? Math.floor(free / 60) +
                          "h " +
                          (free % 60 ? (free % 60) + "m" : "")
                        : free + " min") +
                      " until " +
                      booking.title
                    : "Next on your calendar · " + booking.title
              : task
                ? "Your calendar is clear for the rest of the day."
                : "Choose one task or start a free focus session."}
      </p>
      <div className={s.actions}>
        <div className={s.launch}>
          <button type="button" disabled={busy} onClick={() => void start()}>
            <Icon name="play" size={16} />
            {busy ? "Opening…" : active ? "Return to focus" : "Start focus"}
          </button>
          {!active && (
            <label>
              <select
                aria-label="Focus duration"
                disabled={busy}
                value={minutes}
                onChange={(e) => setDuration(Number(e.target.value))}
              >
                {[5, 10, 15, 25, 30, 45, 60, 90].map((n) => (
                  <option value={n} key={n}>
                    {n} min
                  </option>
                ))}
              </select>
              <Icon name="down" size={14} />
            </label>
          )}
        </div>
        {!active && canSwitch && (
          <button type="button" className={s.translucent} onClick={onSwitch}>
            <Icon name="swap" size={16} />
            Switch task
          </button>
        )}
        {!active && !task && (
          <button type="button" className={s.translucent} onClick={onAdd}>
            Add task
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
