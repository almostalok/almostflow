import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import type {
  AnalyticsReport,
  StudioEntry,
} from "@almostflow/contracts/analytics";
import type {
  HabitTimetable,
  ProjectRecord,
  TaskRecord,
  CalendarDayRecord,
} from "@almostflow/contracts/execution";
import {
  calendarWeek,
  availableSlot,
  calendarDateTime,
} from "@almostflow/contracts/planner";
import { readAll } from "../execution-pages";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
export function Progress({
  owner,
  day,
  tasks,
  project,
  select,
  review,
  revision,
}: {
  owner: string;
  day: string;
  tasks: TaskRecord[];
  project: string;
  select: (v: string) => void;
  review: boolean;
  revision: number;
}) {
  const [projects, load] = useState<ProjectRecord[] | null>();
  const [week, stats] = useState<string[] | null>();
  const done = tasks.filter((t) => t.status === "COMPLETED").length;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readAll<ProjectRecord>("/projects", owner, signal)
      .then((p) => {
        if (!signal.aborted) load(p);
      })
      .catch(() => {
        if (!signal.aborted) load(null);
      });
    return () => controller.abort();
  }, [owner]);
  useEffect(() => {
    if (!review) return;
    const c = new AbortController();
    const { signal } = c;
    const days = calendarWeek(day);
    const monday = days[0];
    Promise.all([
      plannerRequest<AnalyticsReport>(
        owner,
        "/analytics/weekly?day=" + monday,
        { signal },
      ),
      plannerRequest<HabitTimetable>(
        owner,
        "/habits/timetable?from=" + monday + "&to=" + days[6],
        { signal },
      ),
      plannerRequest<StudioEntry[]>(owner, "/insights/studio", { signal }),
    ])
      .then(([report, habits, studio]) => {
        if (signal.aborted) return;
        const due = days.flatMap((d, i) =>
          d <= day
            ? habits.items
                .filter((h) => h.createdDay <= d && h.weekdays.includes(i + 1))
                .map((h) => h.checkedDays.includes(d))
            : [],
        );
        const posts = studio
          .flatMap(({ payload: p }) => (p.kind === "idea" ? p.outputs : []))
          .filter((o) => o.published && days.includes(o.published)).length;
        const mission = studio.find(
          (e) => e.payload.kind === "mission",
        )?.payload;
        const minutes = Math.floor(report.totals.focusSeconds / 60);
        stats([
          minutes >= 60 ? +(minutes / 60).toFixed(1) + "h" : minutes + "m",
          due.filter(Boolean).length + "/" + due.length,
          posts +
            "/" +
            (mission?.kind === "mission" ? mission.weeklyTarget : 3),
        ]);
      })
      .catch(() => {
        if (!signal.aborted) stats(null);
      });
    return () => c.abort();
  }, [day, owner, review, revision]);
  return (
    <>
      <label className="projectPick">
        <span aria-hidden="true">✿</span>
        <select
          aria-label="Filter tasks by project"
          value={project}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">All projects</option>
          {projects?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      {projects === null && (
        <small>
          Projects unavailable. <Link href="/tasks">View tasks</Link>
        </small>
      )}
      <div className="ratio">
        {tasks.length ? (
          <>
            <strong>{Math.round((done * 100) / tasks.length)}%</strong>
            {done} of {tasks.length} planned tasks done
          </>
        ) : (
          <>
            <strong>Ready?</strong>
            <button
              onClick={() => document.getElementById("today-input")?.focus()}
            >
              Plan your first task ↗
            </button>
          </>
        )}
      </div>
      {review && (
        <Link href="/insights#week" className="sunCard">
          <b>This week</b>
          {week ? (
            <div>
              {["Focus", "Routines", "Posts"].map((label, i) => (
                <span key={label}>
                  <strong>{week[i]}</strong>
                  {label}
                </span>
              ))}
            </div>
          ) : (
            <p>
              {week === null ? "Open Insights to review" : "Loading your week…"}
            </p>
          )}
          <i aria-hidden="true">↗</i>
        </Link>
      )}
    </>
  );
}
type Recognition = {
  start: () => void;
  abort: () => void;
  lang: string;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: () => void;
  onend: () => void;
};
type SpeechAPI = new () => Recognition;
export function Voice({ save }: { save: (title: string) => Promise<boolean> }) {
  const [text, edit] = useState("");
  const [opened, open] = useState(false);
  const [listening, listen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");
  const mic = useRef<Recognition | null>(null);
  function stop() {
    const r = mic.current;
    mic.current = null;
    r?.abort();
    listen(false);
  }
  useEffect(
    () => () => {
      const r = mic.current;
      mic.current = null;
      r?.abort();
    },
    [],
  );
  function record() {
    const w = window as Window & {
      SpeechRecognition?: SpeechAPI;
      webkitSpeechRecognition?: SpeechAPI;
    };
    const Engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Engine) {
      tell("Speech is unavailable here. Type your task below.");
      return;
    }
    try {
      const r = new Engine();
      mic.current = r;
      r.lang = navigator.language || "en-US";
      tell("");
      listen(true);
      r.onresult = (e) => {
        if (mic.current === r) {
          edit(e.results[0][0].transcript);
          tell("Review your task before saving.");
        }
      };
      r.onerror = () => {
        if (mic.current === r) {
          tell("Unable to hear you. Type your task or try again.");
          listen(false);
        }
      };
      r.onend = () => {
        if (mic.current === r) {
          mic.current = null;
          listen(false);
        }
      };
      r.start();
    } catch {
      stop();
      tell("Microphone unavailable. Type your task below.");
    }
  }
  return (
    <section aria-label="Voice capture" className="voice">
      <span>Voice capture</span>
      <button
        className="speak"
        aria-expanded={opened}
        onClick={() => {
          open(!opened);
          stop();
        }}
      >
        Speak a task
        <svg aria-hidden="true" viewBox="0 0 100 40">
          {Array.from({ length: 34 }, (_, i) => {
            const h =
              3 + Math.abs(Math.sin(i * 0.32) * Math.cos(i * 0.71)) * 17;
            return (
              <path
                key={i}
                d={"M" + i * 3 + " " + (20 - h) + "v" + 2 * h}
                stroke="currentColor"
                strokeWidth="1.6"
              />
            );
          })}
        </svg>
      </button>
      {opened && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim() || busy || listening) return;
            setBusy(true);
            try {
              if (await save(text.trim())) {
                edit("");
                tell("");
                open(false);
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          <small>
            Your browser may send speech to its recognition service. Audio is
            never stored by Almostflow.
          </small>
          <button
            type="button"
            disabled={busy}
            onClick={listening ? stop : record}
          >
            {listening ? "Stop listening" : "Start listening"}
          </button>
          <p role="status">{listening ? "Listening…" : message}</p>
          <input
            aria-label="Review task"
            placeholder="Or type your task"
            required
            maxLength={200}
            value={text}
            disabled={busy || listening}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            disabled={busy || listening || !text.trim() || text.length > 200}
          >
            Save to today
          </button>
        </form>
      )}
      <button
        className="mic"
        aria-label={opened ? "Close voice capture" : "Open voice capture"}
        onClick={() => {
          stop();
          open(!opened);
        }}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="9" y="2" width="6" height="13" rx="3" />
          <path
            d="M5 10a7 7 0 0 0 14 0M12 17v5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      </button>
    </section>
  );
}
export function Suggestion({
  events,
  day,
  timezone,
  now,
  tasks,
  owner,
  refresh,
}: {
  events: CalendarDayRecord["items"];
  day: string;
  timezone: string;
  now: number;
  tasks: TaskRecord[];
  owner: string;
  refresh: () => void;
}) {
  const [error, warn] = useState("");
  const [busy, set] = useState(false);
  const options = tasks
    .filter((t) => !events.some((e) => e.taskId === t.id))
    .flatMap((task) => {
      const slot = availableSlot(day, timezone, task, events, now);
      return slot ? [{ task, slot }] : [];
    })
    .sort((a, b) => a.slot.startsAt.localeCompare(b.slot.startsAt));
  const choice = options[0];
  if (!choice) return null;
  const { task, slot } = choice;
  async function reserve() {
    set(true);
    warn("");
    try {
      const latest = await plannerRequest<CalendarDayRecord>(
        owner,
        "/events?day=" + day,
      );
      if (
        latest.items.some(
          (e) =>
            e.taskId === task.id ||
            (e.startsAt < slot.endsAt && e.endsAt > slot.startsAt),
        )
      ) {
        warn("Schedule changed. Review the new time.");
        refresh();
        return;
      }
      await plannerRequest(owner, "/events", {
        method: "POST",
        body: {
          id: crypto.randomUUID(),
          taskId: task.id,
          title: task.title,
          kind: "BLOCK",
          source: "PERSONAL",
          ...slot,
        },
      });
      refresh();
    } catch {
      warn("Couldn’t reserve this time. Try again.");
    } finally {
      set(false);
    }
  }
  return (
    <div className="suggest">
      <small>
        Free at {calendarDateTime(new Date(slot.startsAt), timezone).slice(11)}{" "}
        · {task.estimatedMinutes ?? 30} min
      </small>
      <p>{task.title}</p>
      <button onClick={() => void reserve()} disabled={busy}>
        <Icon name="calendar" size={15} /> Reserve time
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
