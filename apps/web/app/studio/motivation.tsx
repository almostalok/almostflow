import { useState } from "react";
import ui from "../tasks/workspace.module.css";
const prompts = [
  "Make time for what matters.",
  "Give one good idea your full attention.",
  "Write the first honest sentence.",
  "Make something you would save.",
  "Start with the part you can finish today.",
  "Share one thing you learned this week.",
  "Leave a clear first step for tomorrow.",
];
export function dailyPrompt(day: string) {
  const index = day ? new Date(day + "T00:00:00Z").getUTCDay() : 5;
  return prompts[(index + 2) % 7];
}
export function Motivation({ owner, today }: { owner: string; today: string }) {
  const [feedback, setFeedback] = useState("");
  function pin(text: string) {
    try {
      localStorage.setItem("almostflow.quote-text." + owner, text);
      localStorage.setItem("almostflow.quote." + owner, "visible");
      setFeedback(
        text
          ? "Pinned on Today in this browser."
          : "Today will show a different prompt each day.",
      );
    } catch {
      setFeedback("Browser storage is unavailable.");
    }
  }
  return (
    <section className={ui.card}>
      <div className={ui.heading}>
        <h2>Motivation</h2>
        <button onClick={() => pin("")}>Rotate daily</button>
      </div>
      <p>Today’s prompt · {dailyPrompt(today)}</p>
      <p role="status">{feedback}</p>
      <ul className={ui.list}>
        {prompts.map((text) => (
          <li key={text}>
            {text}
            <button aria-label={"Pin " + text} onClick={() => pin(text)}>
              Pin
            </button>
          </li>
        ))}
      </ul>
      <form
        className={ui.controls}
        onSubmit={(e) => {
          e.preventDefault();
          const value = String(
            new FormData(e.currentTarget).get("quote"),
          ).trim();
          if (value) pin(value);
        }}
      >
        <input
          name="quote"
          maxLength={100}
          required
          aria-label="My own motivation"
          placeholder="Your own words"
        />
        <button className={ui.primary}>Pin on Today</button>
      </form>
    </section>
  );
}
