"use client";

import {
  EMAIL_DRAFT_MAX_BODY,
  EMAIL_DRAFT_MAX_SUBJECT,
  emailDraftSchema,
  emailDraftUpdateSchema,
  type EmailDraft as Draft,
  type EmailDraftSummary as Summary,
} from "@almostflow/contracts/communications";
import Link from "next/link";
import { WorkspaceHeader } from "../../workspace-header";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readAll } from "../../execution-pages";
import { api, session } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";
import mail from "../communications.module.css";
import { DraftDelivery } from "./delivery";

type Ready = {
  status: "ready";
  owner: string;
  drafts: Summary[];
  current?: Draft;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
const resource = "/communications/drafts";

function DraftEditor({
  view,
  open,
}: {
  view: Ready;
  open: (id?: string, notice?: string) => void;
}) {
  const { current, owner, drafts } = view;
  const [recipients, setRecipients] = useState(
    current?.recipients.join(", ") ?? "",
  );
  const [subject, setSubject] = useState(current?.subject ?? "");
  const [body, setBody] = useState(current?.body ?? "");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ id: string; fingerprint: string }>(undefined);
  const dirty =
    recipients !== (current?.recipients.join(", ") ?? "") ||
    subject !== (current?.subject ?? "") ||
    body !== (current?.body ?? "");

  function navigate(id?: string) {
    if (!dirty || window.confirm("Discard your unsaved draft changes?"))
      open(id);
  }

  async function write(
    action: "save" | "delete",
    event?: FormEvent<HTMLFormElement>,
  ) {
    event?.preventDefault();
    if (busy || conflict) return;
    const input = {
      recipients: recipients
        .split(",")
        .map((recipient) => recipient.trim())
        .filter(Boolean),
      subject,
      body,
    };
    if (
      action === "delete" &&
      (!current || !window.confirm("Delete this email draft?"))
    )
      return;
    if (action === "save" && !emailDraftUpdateSchema.safeParse(input).success) {
      setError("Check the email addresses and draft length.");
      return;
    }
    if (!current) {
      const fingerprint = JSON.stringify(input);
      if (pending.current?.fingerprint !== fingerprint)
        pending.current = { id: crypto.randomUUID(), fingerprint };
    }
    const method = action === "delete" ? "DELETE" : current ? "PATCH" : "POST";
    const id = current?.id ?? pending.current?.id;
    setBusy(true);
    setError("");
    try {
      const response = await api(
        current ? resource + "/" + current.id : resource,
        {
          method,
          headers: {
            "X-Almostflow-Account": owner,
            ...(current && { "If-Match": '"' + current.version + '"' }),
            ...(method !== "DELETE" && { "Content-Type": "application/json" }),
          },
          body:
            method === "DELETE"
              ? undefined
              : JSON.stringify(current ? input : { id, ...input }),
        },
      );
      if (current && (response.status === 409 || response.status === 404)) {
        setConflict(true);
        return;
      }
      if (response.status === 400) {
        setError("Check the email addresses and draft length.");
        return;
      }
      if (!response.ok) throw new Error("Draft write failed");
      open(
        method === "DELETE" ? undefined : id,
        method === "DELETE" ? "Draft deleted." : "Draft saved.",
      );
    } catch {
      setError("Couldn’t save this change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={mail.layout}>
      <aside className={styles.card} aria-labelledby="draft-list">
        <h2 id="draft-list">Saved drafts</h2>
        <button type="button" disabled={busy} onClick={() => navigate()}>
          New draft
        </button>
        {drafts.length ? (
          <ul className={styles.list}>
            {drafts.map((item) => (
              <li key={item.id}>
                <button
                  className={styles.textButton}
                  type="button"
                  aria-current={current?.id === item.id || undefined}
                  disabled={busy}
                  onClick={() => navigate(item.id)}
                >
                  {item.subject || "(No subject)"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>No saved drafts.</p>
        )}
      </aside>

      <section className={styles.card} aria-labelledby="draft-editor">
        <h2 id="draft-editor">{current ? "Edit draft" : "New email draft"}</h2>
        {error && (
          <p className={styles.notice} role="alert">
            {error}
          </p>
        )}
        {conflict && (
          <div className={styles.notice}>
            <p role="alert">
              This draft changed. Your unsaved text is still here.
            </p>
            <button type="button" onClick={() => navigate(current?.id)}>
              Load latest draft
            </button>
          </div>
        )}
        <form
          className={styles.form}
          onSubmit={(event) => void write("save", event)}
        >
          <label htmlFor="draft-recipients">Recipients</label>
          <input
            type="text"
            id="draft-recipients"
            aria-describedby="draft-recipient-help"
            disabled={busy}
            value={recipients}
            onChange={(event) => setRecipients(event.target.value)}
          />
          <p className={styles.muted} id="draft-recipient-help">
            Separate email addresses with commas.
          </p>
          <label htmlFor="draft-subject">Subject</label>
          <input
            id="draft-subject"
            maxLength={EMAIL_DRAFT_MAX_SUBJECT}
            disabled={busy}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
          <label htmlFor="draft-body">Message</label>
          <textarea
            className={mail.body}
            id="draft-body"
            rows={11}
            maxLength={EMAIL_DRAFT_MAX_BODY}
            disabled={busy}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          <div className={styles.controls}>
            <button
              type="submit"
              className={styles.primary}
              disabled={busy || conflict || !dirty}
            >
              Save draft
            </button>
            {current && (
              <button
                type="button"
                disabled={busy || conflict}
                onClick={() => void write("delete")}
              >
                Delete draft
              </button>
            )}
          </div>
        </form>
        {current && (
          <DraftDelivery
            key={current.id + "/" + current.version}
            owner={owner}
            draft={current}
            dirty={dirty || busy || conflict}
          />
        )}
      </section>
    </div>
  );
}

export default function Drafts() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [selection, setSelection] = useState<{ id?: string }>({});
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
        const drafts = await readAll<Summary>(resource, account.id, signal);
        let current: Draft | undefined;
        if (drafts.some(({ id }) => id === selection.id)) {
          const response = await api(resource + "/" + selection.id, {
            signal,
            headers: { "X-Almostflow-Account": account.id },
          });
          if (!response.ok && response.status !== 404)
            throw new Error("Draft unavailable");
          if (response.ok) {
            current = emailDraftSchema.parse((await response.json()).data);
          }
        }
        if (!signal.aborted)
          setView({ status: "ready", owner: account.id, drafts, current });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [selection]);

  function open(id?: string, message = "") {
    setView({ status: "loading" });
    setSelection({ id });
    setNotice(message);
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/communications/follow-ups">Follow-ups</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Email drafts</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading drafts…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your email drafts.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load email drafts.</p>
            <button type="button" onClick={() => open(selection.id)}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && <DraftEditor view={view} open={open} />}
      </div>
    </main>
  );
}
