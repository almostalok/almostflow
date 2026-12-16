"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "./ui-icon";
import s from "./landing.module.css";

const stages = [
  [
    "21:00",
    "Plan tomorrow",
    "Choose a priority before you finish today. Check what fits between meetings and leave a little room for the unexpected.",
  ],
  [
    "09:00",
    "Protect your focus",
    "Start a timer for the task you chose. When a distraction comes up, take a timed break and come back to the same task.",
  ],
  [
    "17:30",
    "Review your day",
    "Check off what you finished. Use the evening reflection to decide what to change tomorrow.",
  ],
] as const;
const tasks = [
  ["Draft the launch post", 45],
  ["Edit a short video", 30],
  ["Reply to feedback", 15],
] as const;
export function Walkthrough({ quiet }: { quiet: boolean }) {
  const [step, select] = useState(0);
  const [priority, pick] = useState(0);
  const [done, mark] = useState<number[]>([]);
  const minutes = tasks[priority][1];
  return (
    <section className={s.walk} tabIndex={-1} id="workflow">
      <motion.div
        className={s.inner}
        initial={quiet ? false : { y: 35 }}
        whileInView={{ y: 0 }}
        viewport={{ once: true, amount: 0.13 }}
        transition={{ duration: 0.65, ease: "easeOut" }}
      >
        <div className={s.label}>
          <i /> How it works
        </div>
        <h2>
          From plan to done<em>.</em>
        </h2>
        <div className={s.journey}>
          <div className={s.steps}>
            {stages.map(([time, title, copy], i) => (
              <div data-active={step === i} key={title}>
                <h3>
                  <button
                    aria-pressed={step === i}
                    aria-controls="example"
                    onClick={() => {
                      select(i);
                      if (window.matchMedia("(max-width:900px)").matches)
                        document.getElementById("example")?.scrollIntoView({
                          behavior: quiet ? "instant" : "smooth",
                          block: "nearest",
                        });
                    }}
                  >
                    <time>{time}</time>
                    {title}
                    <Icon name="next" size={17} />
                  </button>
                </h3>
                <p>{copy}</p>
              </div>
            ))}
          </div>
          <div
            className={s.demo}
            id="example"
            role="region"
            aria-label="Interactive example"
          >
            <div className={s.demoBar}>
              <span>Sample day</span>
              <time>{stages[step][0]}</time>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={step}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: quiet ? 0 : 0.18 }}
              >
                {step === 1 ? (
                  <div className={s.timer}>
                    <svg viewBox="0 0 180 180" aria-hidden="true">
                      <circle
                        cx="90"
                        cy="90"
                        r="82"
                        stroke="#48433e"
                        strokeWidth="7"
                        strokeDasharray="2 6.586"
                        fill="none"
                      />
                      <motion.circle
                        cx="90"
                        cy="90"
                        r="82"
                        stroke="#ff893f"
                        strokeWidth="7"
                        transform="rotate(-90 90 90)"
                        fill="none"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: minutes / 60 }}
                        transition={{ duration: quiet ? 0 : 0.85 }}
                      />
                    </svg>
                    <span>{minutes}:00</span>
                    <strong>{tasks[priority][0]}</strong>
                  </div>
                ) : (
                  <>
                    <strong>
                      {step === 0
                        ? "Pick tomorrow’s priority"
                        : done.length + " of 3 tasks done"}
                    </strong>
                    <div className={s.choices}>
                      {tasks.map(([name, duration], i) => {
                        const selected =
                          step === 0 ? priority === i : done.includes(i);
                        return (
                          <button
                            key={name}
                            aria-pressed={selected}
                            onClick={() =>
                              step === 0
                                ? pick(i)
                                : mark(
                                    selected
                                      ? done.filter((j) => j !== i)
                                      : [...done, i],
                                  )
                            }
                          >
                            <span>
                              {selected && (
                                <Icon
                                  name={step === 0 ? "target" : "check"}
                                  size={15}
                                />
                              )}
                            </span>
                            {name}
                            <small>{duration} min</small>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
            <button className={s.next} onClick={() => select((step + 1) % 3)}>
              {["Preview focus", "Review tasks", "Back to planning"][step]}{" "}
              <Icon name="arrow" size={16} />
            </button>
          </div>
        </div>
      </motion.div>
    </section>
  );
}
