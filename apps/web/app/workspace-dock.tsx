"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./ui-icon";
import { api, session } from "./identity-api";
import styles from "./workspace-dock.module.css";

export const captureSavedEvent = "almostflow:capture-saved";
export type CaptureRecord = { owner: string; kind: "Task" | "Note" };
const more = [
  ["Account", "/"],
  ["Plan", "/plan"],
  ["Habits", "/habits"],
  ["Focus", "/focus"],
  ["Goals", "/goals"],
  ["Analytics", "/analytics"],
  ["Notes", "/notes"],
  ["Collections", "/collections"],
  ["Health logs", "/health"],
  ["Workouts", "/workouts"],
  ["Nutrition", "/nutrition"],
  ["Copilot", "/copilot"],
  ["Communications", "/communications"],
];

function Dock({ path }: { path: string }) {
  const [panel, setPanel] = useState<"capture" | "more" | null>(null);
  const [kind, setKind] = useState<CaptureRecord["kind"]>("Task");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const attempt = useRef<{ id: string; owner: string } | null>(null);
  const captureOwner = useRef<Promise<string | null> | null>(null);
  const captureButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const moreLinks = useRef<HTMLElement>(null);

  useEffect(() => {
    if (panel === "capture") input.current?.focus();
    if (panel === "more") moreLinks.current?.querySelector("a")?.focus();
    if (!panel) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPanel(null);
      (panel === "capture" ? captureButton : moreButton).current?.focus();
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [panel]);

  function toggle(next: typeof panel) {
    setNotice("");
    setSignedOut(false);
    if (next === "capture" && !captureOwner.current)
      captureOwner.current = session()
        .then((account) => account?.id ?? null)
        .catch(() => null);
    setPanel((value) => (value === next ? null : next));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = title.trim();
    if (busy || !text || text.length > (kind === "Note" ? 160 : 200)) return;
    setBusy(true);
    setNotice("");
    setSignedOut(false);
    try {
      const account = await session();
      if (
        !account ||
        (await captureOwner.current) !== account.id ||
        (attempt.current && attempt.current.owner !== account.id)
      ) {
        setSignedOut(true);
        setNotice("Sign in again to save this capture.");
        return;
      }
      const id = attempt.current?.id ?? crypto.randomUUID();
      attempt.current = { id, owner: account.id };
      const response = await api(kind === "Task" ? "/tasks" : "/notes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Almostflow-Account": account.id,
        },
        body: JSON.stringify({
          id,
          title: text,
          ...(kind === "Note" && { body: "" }),
        }),
      });
      if (!response.ok) throw new Error("Capture failed");
      window.dispatchEvent(
        new CustomEvent<CaptureRecord>(captureSavedEvent, {
          detail: { owner: account.id, kind },
        }),
      );
      attempt.current = null;
      captureOwner.current = null;
      setTitle("");
      setNotice(kind + " saved.");
      setPanel(null);
      captureButton.current?.focus();
    } catch {
      setNotice("Couldn’t save. Your draft is still here.");
    } finally {
      setBusy(false);
    }
  }

  const active =
    path === "/today"
      ? "Today"
      : path === "/calendar"
        ? "Calendar"
        : path === "/tasks"
          ? "Tasks"
          : "More";
  return (
    <div className={styles.area}>
      {notice && panel !== "capture" && (
        <div className={styles.notice} role="status">
          {notice} {signedOut && <Link href="/signin">Sign in</Link>}
        </div>
      )}
      {panel === "capture" && (
        <form
          id="workspace-capture"
          className={styles.capture}
          aria-label="Quick capture"
          onSubmit={(event) => void save(event)}
        >
          <div className={styles.segments}>
            {(["Task", "Note"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={kind === item}
                disabled={busy}
                onClick={() => {
                  if (kind !== item) {
                    setKind(item);
                    attempt.current = null;
                  }
                }}
              >
                <Icon name={item === "Task" ? "tasks" : "note"} size={17} />
                {item}
              </button>
            ))}
          </div>
          <input
            ref={input}
            aria-label="What’s on your mind?"
            placeholder="What’s on your mind?"
            value={title}
            required
            maxLength={kind === "Note" ? 160 : 200}
            disabled={busy}
            onChange={(event) => {
              setTitle(event.target.value);
              attempt.current = null;
            }}
          />
          <button
            className={styles.save}
            type="submit"
            disabled={busy || !title.trim()}
          >
            {busy ? "Saving…" : "Save"}
          </button>
          {notice && (
            <p className={styles.feedback} role="status">
              {notice} {signedOut && <Link href="/signin">Sign in</Link>}
            </p>
          )}
        </form>
      )}
      {panel === "more" && (
        <nav
          ref={moreLinks}
          id="workspace-more"
          className={styles.more}
          aria-label="More workspace pages"
        >
          {more.map(([label, href]) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? "page" : undefined}
              onClick={() => setPanel(null)}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      <nav className={styles.dock} aria-label="Workspace">
        <Link
          aria-current={active === "Today" ? "page" : undefined}
          href="/today"
        >
          <Icon name="today" />
          Today
        </Link>
        <Link
          aria-current={active === "Calendar" ? "page" : undefined}
          href="/calendar"
        >
          <Icon name="calendar" />
          Calendar
        </Link>
        <button
          ref={captureButton}
          className={styles.add}
          type="button"
          aria-label="Quick capture"
          aria-expanded={panel === "capture"}
          aria-controls={panel === "capture" ? "workspace-capture" : undefined}
          onClick={() => toggle("capture")}
        >
          <Icon name="add" size={28} />
        </button>
        <Link
          aria-current={active === "Tasks" ? "page" : undefined}
          href="/tasks"
        >
          <Icon name="tasks" />
          Tasks
        </Link>
        <button
          ref={moreButton}
          type="button"
          data-active={active === "More"}
          aria-expanded={panel === "more"}
          aria-controls={panel === "more" ? "workspace-more" : undefined}
          onClick={() => toggle("more")}
        >
          <Icon name="more" />
          More
        </button>
      </nav>
    </div>
  );
}

export function WorkspaceDock() {
  const path = usePathname();
  if (path === "/" || path === "/signin") return null;
  return <Dock key={path} path={path} />;
}
