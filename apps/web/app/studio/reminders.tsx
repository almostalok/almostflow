import { useEffect, useState } from "react";
import Link from "next/link";
import {
  calendarDateTime,
  shiftCalendarDay,
} from "@almostflow/contracts/planner";
import type { StudioEntry } from "@almostflow/contracts/analytics";
import { plannerRequest } from "../planner-client";
import type { Account } from "../identity-api";
import styles from "../workspace-dock.module.css";

function chime() {
  try {
    const context = new AudioContext();
    const note = context.createOscillator(),
      volume = context.createGain();
    note.connect(volume);
    volume.connect(context.destination);
    volume.gain.setValueAtTime(0.12, context.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 1);
    note.frequency.value = 660;
    note.start();
    note.stop(context.currentTime + 1);
    window.setTimeout(() => void context.close(), 1600);
  } catch {}
}
export function ReminderDelivery({ account }: { account: Account }) {
  const [alerts, setAlerts] = useState<string[]>([]);
  useEffect(() => {
    let controller: AbortController;
    let entries: StudioEntry[] | undefined;
    const seen = new Set<string>();
    let lastPlanCheck = "";
    function check() {
      if (!entries || document.hidden) return;
      const local = calendarDateTime(new Date(), account.timezone ?? "UTC");
      const day = local.slice(0, 10),
        time = local.slice(11);
      const mission = entries.find((e) => e.id === "mission")?.payload;
      function show(id: string, title: string, sound = false) {
        const key = ["almostflow.reminder", account.id, id].join(".");
        if (seen.has(key + day)) return;
        try {
          if (localStorage.getItem(key) === day) return;
          localStorage.setItem(key, day);
        } catch {}
        seen.add(key + day);
        setAlerts((old) => [...old, title]);
        if (sound) chime();
      }
      if (
        mission?.kind === "mission"
          ? mission.nudge && time >= mission.evening
          : time >= "21:00"
      ) {
        if (lastPlanCheck !== day) {
          lastPlanCheck = day;
          const signal = controller.signal;
          void plannerRequest<{ approvedAt: string | null }>(
            account.id,
            "/daily-plans/" + shiftCalendarDay(day, 1),
            { signal },
          )
            .then((plan) => {
              if (!signal.aborted && !plan.approvedAt)
                show("plan", "Choose tomorrow’s three priorities.");
            })
            .catch(() => {
              lastPlanCheck = "";
            });
        }
      }
      for (const { id, payload: p } of entries) {
        if (
          p.kind === "reminder" &&
          time >= p.time &&
          (day === p.day || (p.daily && day >= p.day))
        )
          show(id + "." + p.time, p.title, p.sound);
      }
    }
    function refresh() {
      controller?.abort();
      lastPlanCheck = "";
      controller = new AbortController();
      const { signal } = controller;
      void plannerRequest<StudioEntry[]>(
        account.id,
        "/insights/studio?scope=reminders",
        {
          signal,
        },
      )
        .then((data) => {
          if (!signal.aborted) {
            entries = data;
            check();
          }
        })
        .catch(() => {
          if (!signal.aborted) entries = undefined;
        });
    }
    refresh();
    const timer = window.setInterval(check, 10000);
    window.addEventListener("almostflow:studio", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("almostflow:studio", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [account.id, account.timezone]);
  if (!alerts.length) return null;
  return (
    <aside className={styles.notice} aria-label="Reminder">
      <strong role="status">{alerts[0]}</strong>
      <Link href="/plan" onClick={() => setAlerts(alerts.slice(1))}>
        Open planner
      </Link>
      <button type="button" onClick={() => setAlerts(alerts.slice(1))}>
        Dismiss reminder
      </button>
    </aside>
  );
}
