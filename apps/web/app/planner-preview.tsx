"use client";
import {
  AnimatePresence,
  motion,
  useScroll,
  useTransform,
} from "framer-motion";
import Image from "next/image";
import { useRef, useState } from "react";
import home from "../../../docs/design/screenshots/planner-home-desktop.png";
import studio from "../../../docs/design/screenshots/studio.png";
import calendar from "../../../docs/design/screenshots/planner-calendar-expanded.png";
import habits from "../../../docs/design/screenshots/planner-habits-expanded.png";
import { Icon } from "./ui-icon";
import s from "./landing.module.css";
const views = {
  Home: {
    icon: "today",
    image: home,
    alt: "Today showing the current task, focus timer, daily timeline, publishing progress and water log",
    caption:
      "Choose your next task and see how much time you have before the next meeting.",
  },
  Calendar: {
    icon: "calendar",
    image: calendar,
    alt: "Almostflow’s expanded weekly calendar showing hourly blocks, a meeting and an appointment",
    caption:
      "Map out meetings, appointments and time for focused work across the week.",
  },
  Habits: {
    icon: "habit",
    image: habits,
    alt: "Weekly habit timetable and check-in graph",
    caption:
      "Give a habit a time slot and track your check-ins across the week or month.",
  },
  Studio: {
    icon: "studio",
    image: studio,
    alt: "Creator Studio with a publishing target and two versions of an idea",
    caption:
      "Turn one idea into several posts and reserve time to write, record and edit.",
  },
} as const;
type View = keyof typeof views;
export function PlannerPreview({ quiet }: { quiet: boolean }) {
  const [view, setView] = useState<View>("Home");
  const preview = views[view];
  const dialog = useRef<HTMLDialogElement>(null);
  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: section,
    offset: ["start end", "start 24%"],
  });
  const scale = useTransform(scrollYProgress, [0, 1], [0.945, 1]);
  const rotateX = useTransform(scrollYProgress, [0, 1], [6, 0]);
  const switcher = (
    <div className={s.tabs} role="group" aria-label="Preview view">
      {(Object.keys(views) as View[]).map((name) => (
        <button
          type="button"
          key={name}
          aria-pressed={view === name}
          onClick={() => setView(name)}
        >
          {view === name && (
            <motion.span
              className={s.highlight}
              layoutId={quiet ? undefined : "active-preview"}
              transition={{ type: "spring", bounce: 0.14, duration: 0.38 }}
            />
          )}
          <Icon name={views[name].icon} size={16} />
          {name}
        </button>
      ))}
    </div>
  );
  return (
    <section
      id="planner-preview"
      ref={section}
      tabIndex={-1}
      aria-label="Planner preview"
      className={s.preview}
    >
      <motion.div className={s.window} style={quiet ? {} : { scale, rotateX }}>
        <div className={s.toolbar}>
          <span className={s.windowDots} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {switcher}
          <button
            className={s.zoom}
            aria-label="Enlarge preview"
            onClick={() => dialog.current?.showModal()}
          >
            <Icon name="expand" size={19} />
          </button>
        </div>
        <div className={s.screen}>
          <AnimatePresence initial={false} mode="sync">
            <motion.div
              key={view}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: quiet ? 0 : 0.32 }}
            >
              <Image
                unoptimized
                loading="eager"
                src={preview.image}
                alt={preview.alt}
              />
            </motion.div>
          </AnimatePresence>
          <button
            aria-label={"Inspect " + view + " screen"}
            onClick={() => dialog.current?.showModal()}
          />
        </div>
      </motion.div>
      <p className={s.caption} aria-live="polite">
        {preview.caption}
      </p>
      <dialog
        className={s.viewer}
        ref={dialog}
        aria-label={view + " preview"}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <div className={s.toolbar}>
            <strong>{view}</strong>
            <button
              className={s.zoom}
              aria-label="Close preview"
              onClick={() => dialog.current?.close()}
            >
              <Icon name="close" size={19} />
            </button>
          </div>
          <div
            className={s.zoomed}
            tabIndex={0}
            role="region"
            aria-label="Full-size planner"
          >
            <Image unoptimized src={preview.image} alt={preview.alt} />
          </div>
        </div>
      </dialog>
    </section>
  );
}
