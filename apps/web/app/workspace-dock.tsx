"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ReminderDelivery } from "./studio/reminders";
import { Icon } from "./ui-icon";
import { WorkspaceMenu } from "./workspace-menu";
import { workspaceGroups } from "./workspace-pages";
import { api, session } from "./identity-api";
import { enqueueTask } from "./tasks/task-outbox";
import { useWaterReminderDelivery } from "./today/water";
import styles from "./workspace-dock.module.css";

export const captureSavedEvent = "almostflow:capture-saved";
export const workspaceMenuEvent = "almostflow:open-menu";
export const workspaceAccountEvent = "almostflow:verified-account";
export type CaptureRecord = { owner: string; kind: "Task" | "Note" };
function Dock({ path }: { path: string }) {
  const [panel, setPanel] = useState<"capture" | "more" | null>(null);
  const [kind, setKind] = useState<CaptureRecord["kind"]>("Task");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [account, setAccount] = useState<Awaited<ReturnType<typeof session>>>();
  const attempt = useRef<{ id: string; owner: string } | null>(null);
  const captureOwner = useRef<string | null>(null);
  const verifiedOwner = useRef<string | null>(null);
  const ownerLookup = useRef<Promise<void> | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useWaterReminderDelivery(account?.id, account?.timezone ?? "UTC");

  useEffect(() => {
    let current = true;
    void session()
      .then((value) => {
        if (current) setAccount(value);
      })
      .catch(() => {
        if (current) setAccount(null);
      });
    return () => {
      current = false;
    };
  }, [path]);

  useEffect(() => {
    const openMenu = () => {
      opener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setPanel("more");
    };
    const remember = (event: Event) => {
      verifiedOwner.current = (event as CustomEvent<string | null>).detail;
    };
    window.addEventListener(workspaceMenuEvent, openMenu);
    window.addEventListener(workspaceAccountEvent, remember);
    return () => {
      window.removeEventListener(workspaceMenuEvent, openMenu);
      window.removeEventListener(workspaceAccountEvent, remember);
    };
  }, []);

  useEffect(() => {
    setPanel(null);
    setNotice("");
    const page = workspaceGroups
      .flatMap(({ pages }) => pages)
      .find(({ href }) => href === path);
    document.title = page ? page.label + " · Almostflow" : "Almostflow";
  }, [path]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k" &&
        !event.repeat &&
        !event.isComposing
      ) {
        event.preventDefault();
        window.dispatchEvent(new Event(workspaceMenuEvent));
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    if (panel !== "capture") return;
    input.current?.focus();
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPanel(null);
      opener.current?.focus();
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [panel]);

  function toggle(next: "capture" | "more") {
    setNotice("");
    setSignedOut(false);
    if (next === "capture" && !captureOwner.current && !ownerLookup.current)
      ownerLookup.current = session()
        .then((account) => {
          verifiedOwner.current = account?.id ?? null;
          if (account) captureOwner.current = account.id;
        })
        .catch(() => {})
        .finally(() => {
          ownerLookup.current = null;
        });
    setPanel((value) => (value === next ? null : next));
  }

  function dismissMenu() {
    setPanel(null);
    opener.current?.focus();
  }

  function saved(owner: string, message: string) {
    window.dispatchEvent(
      new CustomEvent<CaptureRecord>(captureSavedEvent, {
        detail: { owner, kind },
      }),
    );
    attempt.current = null;
    captureOwner.current = null;
    setTitle("");
    setNotice(message);
    setPanel(null);
    opener.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = title.trim();
    if (busy || !text || text.length > (kind === "Note" ? 160 : 200)) return;
    setBusy(true);
    setNotice("");
    setSignedOut(false);
    try {
      await ownerLookup.current;
      const offlineOwner = captureOwner.current ?? verifiedOwner.current;
      if (kind === "Task" && !navigator.onLine && offlineOwner) {
        const id = attempt.current?.id ?? crypto.randomUUID();
        await enqueueTask({
          owner: offlineOwner,
          operationId: id,
          taskId: id,
          body: { id, title: text, projectId: null, priority: "NORMAL" },
        });
        saved(offlineOwner, "Task saved on this device. Waiting to sync.");
        return;
      }
      const account = await session();
      verifiedOwner.current = account?.id ?? null;
      if (
        !account ||
        (captureOwner.current && captureOwner.current !== account.id) ||
        (attempt.current && attempt.current.owner !== account.id)
      ) {
        setSignedOut(true);
        setNotice("Sign in again to save this capture.");
        return;
      }
      captureOwner.current = account.id;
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
      saved(account.id, kind + " saved.");
    } catch {
      setNotice("Couldn’t save. Your draft is still here.");
    } finally {
      setBusy(false);
    }
  }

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
            pattern={".*\\S.*"}
            maxLength={kind === "Note" ? 160 : 200}
            disabled={busy}
            onChange={(event) => {
              setTitle(event.target.value);
              attempt.current = null;
            }}
          />
          <button className={styles.save} type="submit" disabled={busy}>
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
        <WorkspaceMenu
          path={path}
          onDismiss={dismissMenu}
          onNavigate={() => setPanel(null)}
          onCapture={() => toggle("capture")}
          onCustomize={
            path === "/today"
              ? () => {
                  setPanel(null);
                  window.dispatchEvent(new Event("almostflow:customize-today"));
                }
              : undefined
          }
        />
      )}
      {account && <ReminderDelivery key={account.id} account={account} />}
      <WorkspaceLinks path={path} />
    </div>
  );
}

export function WorkspaceLinks({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  const links = [
    ["/today", "Today", "today"],
    ["/calendar", "Calendar", "calendar"],
    ["/studio", "Studio", "note"],
    ["/goals", "Goals", "target"],
    ["/insights", "Insights", "chart"],
  ] as const;
  const section = ["/habits", "/tasks", "/plan", "/focus"].includes(path)
    ? "/today"
    : path === "/analytics"
      ? "/insights"
      : path;
  return (
    <nav className={styles.dock} aria-label="Workspace">
      {links.map(([href, title, icon]) => (
        <Link
          key={href}
          href={href}
          aria-current={href === section ? "page" : undefined}
          onClick={onNavigate}
        >
          <Icon name={icon} size={28} />
          {title}
        </Link>
      ))}
    </nav>
  );
}

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const workspace = path !== "/" && path !== "/signin";
  return (
    <div className={workspace ? styles.frame : undefined}>
      <div
        className={styles.page}
        data-workspace-scroll={workspace || undefined}
      >
        {children}
      </div>
      {workspace && <Dock path={path} />}
    </div>
  );
}
