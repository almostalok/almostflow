"use client";

import {
  GMAIL_METADATA_SCOPE,
  gmailMetadataMailboxSchema,
  type GmailMetadataMailbox as Mailbox,
} from "@almostflow/contracts/communications";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";
import mail from "./communications.module.css";

type Ready = {
  status: "ready";
  owner: string;
  timezone: string;
  mailbox: Mailbox;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };

const integration = "/communications/gmail";

function MailboxPreview({
  updated,
  view,
  reload,
}: {
  view: Ready;
  updated: (mailbox: Mailbox, notice: string) => void;
  reload: () => void;
}) {
  const { mailbox } = view;
  const { threads } = mailbox;
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<"connect" | "refresh" | "disconnect">();
  const [error, setError] = useState("");
  const time = new Intl.DateTimeFormat(undefined, {
    timeZone: view.timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });

  async function update(action: "connect" | "refresh" | "disconnect") {
    if (
      action === "disconnect" &&
      !window.confirm(
        "Disconnect the Gmail preview and remove its imported metadata?",
      )
    )
      return;
    setBusy(action);
    setError("");
    try {
      const refresh = action === "refresh";
      const response = await api(
        integration + (refresh ? "/refresh" : "/consent"),
        {
          method: refresh ? "POST" : "PUT",
          headers: {
            "X-Almostflow-Account": view.owner,
            ...(!refresh && { "Content-Type": "application/json" }),
          },
          body: refresh
            ? undefined
            : JSON.stringify({
                version: mailbox.version,
                scope: action === "connect" ? GMAIL_METADATA_SCOPE : null,
              }),
        },
      );
      if (response.status === 409) {
        reload();
        return;
      }
      if (!response.ok) throw new Error("Mailbox action failed");
      const data = gmailMetadataMailboxSchema.parse(
        (await response.json()).data,
      );
      setConsent(false);
      updated(
        data,
        {
          connect: "Gmail preview connected.",
          refresh: "Mailbox refreshed.",
          disconnect: "Gmail preview disconnected.",
        }[action],
      );
    } catch {
      setError("Couldn’t update the Gmail preview. Try again.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className={mail.layout}>
      <section className={styles.card} aria-labelledby="gmail-preview">
        <h2 id="gmail-preview">Gmail preview</h2>
        {!mailbox.available && !mailbox.consent ? (
          <p>Gmail is currently unavailable.</p>
        ) : mailbox.consent ? (
          <>
            <p>
              {mailbox.available
                ? "Connected to a sample mailbox."
                : "The Gmail preview is unavailable. You can still revoke access."}
            </p>
            {mailbox.lastRefreshedAt && (
              <p className={styles.muted}>
                Last refreshed{" "}
                <time dateTime={mailbox.lastRefreshedAt}>
                  {time.format(new Date(mailbox.lastRefreshedAt))}
                </time>
              </p>
            )}
            <div className={styles.controls}>
              <button
                className={styles.primary}
                type="button"
                disabled={!!busy || !mailbox.available}
                onClick={() => void update("refresh")}
              >
                Refresh mailbox
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void update("disconnect")}
              >
                Disconnect preview
              </button>
            </div>
          </>
        ) : (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (consent) void update("connect");
            }}
          >
            <p className={styles.muted}>
              The preview uses sample subjects, senders, and dates.
            </p>
            <label className={mail.consent}>
              <input
                type="checkbox"
                checked={consent}
                disabled={!!busy}
                onChange={(event) => setConsent(event.target.checked)}
              />
              Allow almostflow to read sample thread metadata
            </label>
            <button className={styles.primary} disabled={!consent || !!busy}>
              Connect preview
            </button>
          </form>
        )}
        {busy && <p role="status">Updating Gmail preview…</p>}
        {error && (
          <p className={styles.notice} role="alert">
            {error}
          </p>
        )}
      </section>
      <section className={styles.card} aria-labelledby="mailbox-threads">
        <h2 id="mailbox-threads">Mailbox threads</h2>
        {threads.length ? (
          <ul className={styles.list}>
            {threads.map((thread) => (
              <li key={thread.threadId}>
                <div className={mail.thread}>
                  <h3>{thread.subject}</h3>
                  {thread.unread && (
                    <span className={styles.muted}>Unread</span>
                  )}
                  <span>{thread.sender}</span>
                  <span className={styles.muted}>
                    {thread.messageCount}{" "}
                    {thread.messageCount === 1 ? "message" : "messages"}
                  </span>
                </div>
                <time dateTime={thread.receivedAt}>
                  {time.format(new Date(thread.receivedAt))}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {!mailbox.available
              ? "The sample mailbox is unavailable."
              : mailbox.consent
                ? "No threads yet. Refresh the mailbox to load sample threads."
                : "Connect the preview to see sample threads."}
          </p>
        )}
      </section>
    </div>
  );
}

export default function Communications() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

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
        const response = await api(integration, {
          signal,
          headers: { "X-Almostflow-Account": account.id },
        });
        if (!response.ok) throw new Error("Mailbox unavailable");
        const mailbox = gmailMetadataMailboxSchema.parse(
          (await response.json()).data,
        );
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            timezone: account.timezone ?? "UTC",
            mailbox,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  function reload(message = "") {
    setView({ status: "loading" });
    setNotice(message);
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/">
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/copilot">Copilot</Link>
          <Link href="/communications/drafts">Drafts</Link>
          <Link href="/communications/follow-ups">Follow-ups</Link>
          <Link href="/">Account</Link>
        </nav>
      </header>
      <div className={styles.content}>
        <h1>Communications</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && (
          <p role="status">Loading communications…</p>
        )}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open Communications.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load Communications.</p>
            <button type="button" onClick={() => reload()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <MailboxPreview
            view={view}
            reload={() =>
              reload("Gmail settings changed. Review the current settings.")
            }
            updated={(mailbox, message) => {
              setNotice(message);
              setView({ ...view, mailbox });
            }}
          />
        )}
      </div>
    </main>
  );
}
