"use client";

import type { CalendarDayRecord } from "@almostflow/contracts/execution";
import { monthAt, monthCells } from "@almostflow/contracts/planner";
import { Icon } from "../ui-icon";
import styles from "../planner.module.css";

const dateLabel = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function MonthPicker({
  month,
  selected,
  today,
  days,
  onChangeMonth,
  onSelect,
}: {
  month: string;
  selected: string;
  today: string;
  days: CalendarDayRecord[];
  onChangeMonth: (day: string) => void;
  onSelect: (day: string) => void;
}) {
  const activity = new Map(
    days.map(({ day, items }) => [
      day,
      {
        meeting: items.some(({ kind }) => kind === "MEETING"),
        appointment: items.some(({ kind }) => kind === "APPOINTMENT"),
      },
    ]),
  );
  const title = dateLabel.format(new Date(month + "T00:00:00Z"));
  return (
    <div>
      <div className={styles.monthToolbar}>
        <button
          className={styles.iconButton}
          type="button"
          aria-label="Previous month"
          onClick={() => onChangeMonth(monthAt(month, -1))}
        >
          <Icon name="previous" size={18} />
        </button>
        <strong>{title}</strong>
        <button
          className={styles.iconButton}
          type="button"
          aria-label="Next month"
          onClick={() => onChangeMonth(monthAt(month, 1))}
        >
          <Icon name="next" size={18} />
        </button>
      </div>
      <div className={styles.monthGrid} aria-label={title}>
        {weekdays.map((day) => (
          <span key={day}>{day}</span>
        ))}
        {monthCells(month).map((day, index) => {
          if (!day) return <span key={"blank-" + index} aria-hidden="true" />;
          const markers = activity.get(day);
          const date = Number(day.slice(-2));
          return (
            <button
              key={day}
              type="button"
              aria-label={
                date +
                " " +
                title +
                (markers?.meeting ? ", meeting" : "") +
                (markers?.appointment ? ", appointment" : "")
              }
              aria-current={day === today ? "date" : undefined}
              aria-pressed={day === selected}
              onClick={() => onSelect(day)}
            >
              {date}
              <span className={styles.dateDots} aria-hidden="true">
                {markers?.meeting && <i data-kind="MEETING" />}
                {markers?.appointment && <i data-kind="APPOINTMENT" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
