import { useEffect, useState } from "react";
import Link from "next/link";
import type { StudioEntry } from "@almostflow/contracts/analytics";
import { calendarWeek } from "@almostflow/contracts/planner";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import s from "./day.module.css";

export function Publishing({ owner, day }: { owner: string; day: string }) {
  const [entries, setEntries] = useState<StudioEntry[] | null>();
  useEffect(() => {
    const controller = new AbortController();
    void plannerRequest<StudioEntry[]>(owner, "/insights/studio", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setEntries(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEntries(null);
      });
    return () => controller.abort();
  }, [owner]);
  const week = calendarWeek(day);
  const mission = entries?.find((e) => e.id === "mission")?.payload;
  const posts =
    entries?.flatMap(({ payload: p }) =>
      p.kind === "idea" ? p.outputs.map((o) => ({ ...o, title: p.title })) : [],
    ) ?? [];
  const next = posts
    .filter((o) => !o.published)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  const target = mission?.kind === "mission" ? mission.weeklyTarget : 3;
  const count = posts.filter(
    (p) => p.published && week.includes(p.published),
  ).length;
  return (
    <Link prefetch={false} href="/studio" className={s.publish}>
      <span className={s.film}>
        <Icon name="studio" size={20} />
      </span>
      <div>
        <strong>{next?.title ?? "Creator Studio"}</strong>
        <small>
          {entries === null
            ? "Open Studio to retry"
            : !entries
              ? "Loading…"
              : next
                ? next.platform +
                  " · " +
                  next.stage +
                  " · " +
                  (next.deadline === day
                    ? "Due today"
                    : (next.deadline < day ? "Overdue " : "Due ") +
                      next.deadline)
                : posts.length
                  ? "All versions published"
                  : "Plan your next post"}
        </small>
      </div>
      {entries && (
        <aside>
          <span>
            {count} / {target} this week
          </span>
          <progress max={target} value={count} aria-label="Posts this week" />
        </aside>
      )}
      <Icon name="next" size={16} />
    </Link>
  );
}
