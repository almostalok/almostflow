"use client";

import {
  COPILOT_MAX_PROMPT,
  COPILOT_MAX_TITLE,
  type CopilotConversation as Conversation,
  type CopilotConversationSummary as Summary,
  type CopilotTurn as Turn,
} from "@almostflow/contracts/copilot";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readAll } from "../execution-pages";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import chat from "./copilot.module.css";

type View =
  | { status: "loading" | "signedOut" | "error" }
  | {
      status: "ready";
      owner: string;
      conversations: Summary[];
      current?: Conversation;
    };
const resource = "/copilot/conversations";

function Workspace({
  view,
  open,
}: {
  view: Extract<View, { status: "ready" }>;
  open: (id?: string) => void;
}) {
  const { current, owner, conversations } = view;
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState(current?.turns ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<{ value: string; id: string }>(undefined);

  async function post(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = (current ? prompt : title).trim();
    if (!value || busy || current?.providerAvailable === false) return;
    if (pending.current?.value !== value)
      pending.current = { value, id: crypto.randomUUID() };
    const { id } = pending.current;
    setBusy(true);
    setError("");
    try {
      const response = await api(
        current ? resource + "/" + current.id + "/turns" : resource,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Almostflow-Account": owner,
          },
          body: JSON.stringify(
            current ? { id, prompt: value } : { id, title: value },
          ),
        },
      );
      if (response.status === 503) {
        setError(
          "Copilot couldn’t reply. Your message is still here. Try again.",
        );
        return;
      }
      if (!response.ok) {
        const problem: { error?: { code?: string } } = await response.json();
        if (problem.error?.code === "TURN_LIMIT") {
          setError(
            "This conversation is full. Start a new conversation to send another message.",
          );
          return;
        }
        throw new Error("Request failed");
      }
      if (!current) {
        open(id);
        return;
      }
      const { data }: { data: Turn } = await response.json();
      setTurns((items) =>
        items.some((item) => item.id === data.id)
          ? items
          : [...items, data].sort((a, b) => a.position - b.position),
      );
      pending.current = undefined;
      setPrompt("");
    } catch {
      setError(
        current
          ? "Couldn’t send your message. Try again."
          : "Couldn’t create the conversation. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={chat.layout}>
      <aside className={styles.card} aria-labelledby="copilot-conversations">
        <h2 id="copilot-conversations">Conversations</h2>
        <button type="button" disabled={busy} onClick={() => open()}>
          New conversation
        </button>
        {conversations.length > 0 && (
          <ul className={styles.list}>
            {conversations.map((item) => (
              <li key={item.id}>
                <button
                  className={styles.textButton}
                  type="button"
                  aria-current={current?.id === item.id || undefined}
                  disabled={busy}
                  onClick={() => open(item.id)}
                >
                  {item.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className={styles.card} aria-labelledby="copilot-thread">
        <h2 id="copilot-thread">{current?.title ?? "New conversation"}</h2>
        {current && (
          <>
            {current.providerAvailable && (
              <p className={styles.muted}>Local preview uses sample replies.</p>
            )}
            <ol
              className={chat.thread}
              aria-live="polite"
              aria-label="Conversation messages"
            >
              {turns.flatMap((turn) => [
                <li
                  key={turn.id + "-user"}
                  className={chat.message}
                  data-role="user"
                >
                  <strong>You</strong>
                  <p>{turn.prompt}</p>
                </li>,
                <li key={turn.id + "-copilot"} className={chat.message}>
                  <strong>Copilot</strong>
                  <p>{turn.reply}</p>
                </li>,
              ])}
            </ol>
            {!turns.length && <p className={styles.muted}>No messages yet.</p>}
            {!current.providerAvailable && (
              <p role="status">Copilot is currently unavailable.</p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className={styles.notice}>
            {error}
          </p>
        )}
        <form
          className={styles.form + " " + chat.composer}
          onSubmit={(event) => void post(event)}
        >
          {current ? (
            <>
              <label htmlFor="copilot-prompt">Message</label>
              <textarea
                id="copilot-prompt"
                rows={4}
                required
                maxLength={COPILOT_MAX_PROMPT}
                disabled={busy || !current.providerAvailable}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
              />
              <div>
                <button
                  className={styles.primary}
                  disabled={
                    busy || !prompt.trim() || !current.providerAvailable
                  }
                >
                  Send message
                </button>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="copilot-title">Conversation title</label>
              <input
                id="copilot-title"
                required
                maxLength={COPILOT_MAX_TITLE}
                disabled={busy}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
              <div>
                <button
                  className={styles.primary}
                  disabled={busy || !title.trim()}
                >
                  Create conversation
                </button>
              </div>
            </>
          )}
        </form>
        {busy && (
          <p role="status">
            {current ? "Waiting for Copilot…" : "Creating conversation…"}
          </p>
        )}
      </section>
    </div>
  );
}

export default function Copilot() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [selection, setSelection] = useState<{ id?: string }>({});

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const conversations = await readAll<Summary>(
          resource,
          account.id,
          signal,
        );
        let current: Conversation | undefined;
        if (selection.id) {
          const response = await api(resource + "/" + selection.id, {
            signal,
            headers: { "X-Almostflow-Account": account.id },
          });
          if (!response.ok) throw new Error("Conversation failed to load");
          const { data }: { data: Conversation } = await response.json();
          current = data;
        }
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            current,
            conversations,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [selection]);

  function open(id?: string) {
    setView({ status: "loading" });
    setSelection({ id });
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/notes">Notes</Link>
          <Link href="/copilot/proposals">Plan proposals</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Copilot</h1>
        {view.status === "loading" && (
          <p role="status">Loading conversations…</p>
        )}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to use Copilot.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load Copilot.</p>
            <button type="button" onClick={() => open(selection.id)}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && <Workspace view={view} open={open} />}
      </div>
    </main>
  );
}
