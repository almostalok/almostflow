"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { plannerRequest } from "../planner-client";
import { Icon } from "../ui-icon";
import styles from "../planner.module.css";

export function FocusStrip({ owner }: { owner: string }) {
  const [minutes, setMinutes] = useState(25);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = useRef<{ id: string; minutes: number }>(undefined);
  const router = useRouter();
  async function start() {
    if (busy) return;
    setBusy(true);
    setError("");
    if (draft.current?.minutes !== minutes)
      draft.current = { id: crypto.randomUUID(), minutes };
    try {
      const existing = await plannerRequest<
        { id: string; endedAt: string | null }[]
      >(owner, "/focus-sessions");
      const active = existing.find(({ endedAt }) => endedAt === null);
      if (!active) {
        await plannerRequest(owner, "/focus-sessions", {
          method: "POST",
          body: { id: draft.current.id, targetMinutes: minutes },
        });
      }
      router.push("/focus");
    } catch {
      setError("Couldn’t start focus. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.utilityCard} aria-label="Focus mode">
      <h2>
        <Icon name="target" size={32} />
        Focus mode
      </h2>
      <select
        className={styles.field}
        aria-label="Focus duration"
        disabled={busy}
        value={minutes}
        onChange={(event) => setMinutes(Number(event.target.value))}
      >
        {[15, 25, 45, 60].map((value) => (
          <option value={value} key={value}>
            {value} min
          </option>
        ))}
      </select>
      <button
        className={styles.coral}
        type="button"
        disabled={busy}
        onClick={() => void start()}
      >
        <Icon name="play" size={16} /> Start
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
