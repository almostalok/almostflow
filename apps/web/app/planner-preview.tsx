"use client";

import Image from "next/image";
import { useState } from "react";
import home from "../../../docs/design/screenshots/planner-home-desktop.png";
import calendar from "../../../docs/design/screenshots/planner-calendar-expanded.png";
import { Icon } from "./ui-icon";
import styles from "./landing.module.css";

const previews = {
  Home: {
    icon: "today",
    image: home,
    alt: "Almostflow Home showing a timed agenda, a month calendar with appointments, and today's priorities",
  },
  Calendar: {
    icon: "calendar",
    image: calendar,
    alt: "Almostflow's expanded weekly calendar showing hourly blocks, a meeting, and an appointment",
  },
} as const;

export function PlannerPreview() {
  const [view, setView] = useState<keyof typeof previews>("Home");
  const preview = previews[view];

  return (
    <section
      className={styles.preview}
      id="planner-preview"
      aria-labelledby="preview-title"
    >
      <div className={styles.previewToolbar}>
        <h2 id="preview-title">Planner preview</h2>
        <div className={styles.switcher} role="group" aria-label="Preview view">
          {(["Home", "Calendar"] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={view === name}
              onClick={() => setView(name)}
            >
              <Icon name={previews[name].icon} size={17} /> {name}
            </button>
          ))}
        </div>
      </div>
      <Image
        className={styles.screenshot}
        src={preview.image}
        alt={preview.alt}
        sizes="(max-width: 1250px) 100vw, 1180px"
        loading={view === "Home" ? "eager" : "lazy"}
      />
    </section>
  );
}
