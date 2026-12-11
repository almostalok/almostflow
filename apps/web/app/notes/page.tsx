"use client";

import type {
  NoteHistory,
  NoteRecord,
  NoteSummary,
} from "@almostflow/contracts/knowledge";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { Icon } from "../ui-icon";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readAll } from "../execution-pages";
import { api, session } from "../identity-api";
import { captureSavedEvent, type CaptureRecord } from "../workspace-dock";
import styles from "../tasks/workspace.module.css";
import { Attachments } from "./attachments";
import editor from "./notes.module.css";

type Ready = {
  status: "ready";
  owner: string;
  timezone: string;
  notes: NoteSummary[];
  note?: NoteRecord;
  history: NoteHistory;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };

const resource = "/notes";

async function read<T>(
  owner: string,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await api(path, {
    signal,
    headers: { "X-Almostflow-Account": owner },
  });
  if (!response.ok) throw new Error("Notes are unavailable");
  const { data }: { data: T } = await response.json();
  return data;
}

function historyPage(
  owner: string,
  id: string,
  cursor?: string,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ limit: "10" });
  if (cursor) query.set("cursor", cursor);
  return read<NoteHistory>(
    owner,
    resource + "/" + id + "/versions?" + query,
    signal,
  );
}

function Editor({
  view,
  open,
  onSaved,
}: {
  view: Ready;
  open: (selection: string, notice?: string) => void;
  onSaved: (selection: string, notice: string) => void;
}) {
  const { note, owner, notes } = view;
  const [title, setTitle] = useState(note?.title ?? "");
  const [filter, setFilter] = useState("");
  const [body, setBody] = useState(note?.body ?? "");
  const [history, setHistory] = useState(view.history);
  const [busy, setBusy] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const draft = useRef<{ signature: string; id: string }>(undefined);
  const dirty = title !== (note?.title ?? "") || body !== (note?.body ?? "");
  const visibleNotes = notes.filter(({ title }) =>
    title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  useEffect(() => {
    if (!dirty) return;
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const datetime = new Intl.DateTimeFormat(undefined, {
    timeZone: view.timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const path = note ? resource + "/" + note.id : resource;

  function allowDiscard() {
    return !dirty || window.confirm("Discard your unsaved changes?");
  }

  async function write(
    endpoint: string,
    method: "POST" | "PATCH" | "DELETE",
    selection: string,
    success: string,
    input?: object,
  ) {
    setError("");
    setBusy(true);
    try {
      const response = await api(endpoint, {
        method,
        headers: {
          "X-Almostflow-Account": owner,
          ...(input && { "Content-Type": "application/json" }),
          ...(note && { "If-Match": `"${note.version}"` }),
        },
        body: input && JSON.stringify(input),
      });
      if (note && (response.status === 409 || response.status === 404)) {
        setConflict(true);
        return;
      }
      if (!response.ok) throw new Error("Note change failed");
      onSaved(selection, success);
    } catch {
      setError("Couldn’t save this change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || conflict || (note && !dirty)) return;
    const input = { title: title.trim(), body };
    if (!input.title) {
      setError("Enter a title for your note.");
      return;
    }
    if (note) {
      void write(path, "PATCH", note.id, "Note saved.", input);
      return;
    }
    const signature = JSON.stringify(input);
    if (draft.current?.signature !== signature)
      draft.current = { signature, id: crypto.randomUUID() };
    void write(path, "POST", draft.current.id, "Note created.", {
      id: draft.current.id,
      ...input,
    });
  }

  async function loadOlder() {
    if (!note || !history.nextCursor || moreBusy) return;
    setMoreBusy(true);
    setError("");
    try {
      const page = await historyPage(owner, note.id, history.nextCursor);
      setHistory((current) => ({
        items: [
          ...current.items,
          ...page.items.filter(
            ({ version }) =>
              !current.items.some((item) => item.version === version),
          ),
        ],
        nextCursor: page.nextCursor,
      }));
    } catch {
      setError("Couldn’t load older revisions. Try again.");
    } finally {
      setMoreBusy(false);
    }
  }

  return (
    <div className={editor.layout}>
      <aside className={styles.card} aria-labelledby="notes-list">
        <div className={styles.heading}>
          <h2 id="notes-list">Your notes</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (allowDiscard()) open("new");
            }}
            className={editor.newNote}
          >
            <Icon name="add" size={18} /> New note
          </button>
        </div>
        {!!notes.length && (
          <input
            className={editor.filter}
            type="search"
            aria-label="Filter notes"
            value={filter}
            placeholder="Filter by title"
            maxLength={160}
            onChange={(event) => setFilter(event.target.value)}
          />
        )}
        {visibleNotes.length ? (
          <ul className={editor.noteList}>
            {visibleNotes.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={editor.noteRow}
                  aria-current={item.id === note?.id ? "true" : undefined}
                  disabled={busy}
                  onClick={() => {
                    if (item.id !== note?.id && allowDiscard()) open(item.id);
                  }}
                >
                  <Icon name="note" size={16} />
                  <span>{item.title}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>
            {filter.trim()
              ? "No matching notes."
              : "Your notes will appear here."}
          </p>
        )}
      </aside>

      <div className={editor.stack}>
        <section className={styles.card} aria-labelledby="note-editor">
          <div className={styles.heading}>
            <h2 id="note-editor">{note ? "Editor" : "New note"}</h2>
            {dirty || note ? (
              <span
                className={editor.saveStatus}
                data-dirty={dirty}
                role="status"
              >
                {busy ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}
              </span>
            ) : null}
          </div>
          {error && (
            <p role="alert" className={styles.notice}>
              {error}
            </p>
          )}
          {conflict && (
            <div className={styles.notice}>
              <p role="alert">
                This note changed since you opened it. Your draft is still here.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (note && allowDiscard()) open(note.id);
                }}
              >
                Load latest note
              </button>
            </div>
          )}
          <form
            className={styles.form}
            onSubmit={save}
            onKeyDown={(event) => {
              if (
                !event.nativeEvent.isComposing &&
                (event.ctrlKey || event.metaKey) &&
                event.key.toLowerCase() === "s"
              ) {
                event.preventDefault();
                if (!busy && !conflict && (!note || dirty))
                  event.currentTarget.requestSubmit();
              }
            }}
          >
            <label htmlFor="note-title">Title</label>
            <input
              id="note-title"
              value={title}
              maxLength={160}
              required
              disabled={busy}
              onChange={(event) => setTitle(event.target.value)}
            />
            <label htmlFor="note-body">Note</label>
            <textarea
              id="note-body"
              className={editor.body}
              rows={12}
              value={body}
              maxLength={16000}
              disabled={busy}
              onChange={(event) => setBody(event.target.value)}
            />
            <div className={styles.controls}>
              <button
                type="submit"
                aria-keyshortcuts="Control+S Meta+S"
                className={styles.primary}
                disabled={busy || conflict || (Boolean(note) && !dirty)}
              >
                Save note
              </button>
              {note && (
                <button
                  type="button"
                  disabled={busy || conflict}
                  onClick={() => {
                    if (window.confirm("Delete this note?"))
                      void write(path, "DELETE", "new", "Note deleted.");
                  }}
                >
                  Delete note
                </button>
              )}
            </div>
          </form>
        </section>

        {note && <Attachments key={note.id} owner={owner} noteId={note.id} />}

        {note && (
          <section className={styles.card} aria-labelledby="note-history">
            <h2 id="note-history">Revision history</h2>
            <ul className={styles.list}>
              {history.items.map((item) => (
                <li key={item.version} className={editor.historyRow}>
                  <details>
                    <summary>
                      Revision {item.version} ·{" "}
                      <time dateTime={item.savedAt}>
                        {datetime.format(new Date(item.savedAt))}
                      </time>
                    </summary>
                    <h3>{item.title}</h3>
                    <pre className={editor.preview}>
                      {item.body || "Empty note"}
                    </pre>
                    {item.restoredFromVersion && (
                      <p className={styles.muted}>
                        Restored from revision {item.restoredFromVersion}
                      </p>
                    )}
                  </details>
                  {item.version !== note.version && (
                    <button
                      type="button"
                      disabled={busy || conflict}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Restore this revision as the current note?",
                          )
                        )
                          void write(
                            path + "/versions/" + item.version + "/restore",
                            "POST",
                            note.id,
                            "Revision restored.",
                          );
                      }}
                    >
                      Restore revision {item.version}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {history.nextCursor && (
              <button
                type="button"
                disabled={moreBusy}
                onClick={() => void loadOlder()}
              >
                Load older revisions
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

export default function Notes() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [wanted, setWanted] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void (async () => {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const notes = await readAll<NoteSummary>(resource, account.id, signal);
        const requested =
          wanted ?? new URLSearchParams(window.location.search).get("note");
        const selected =
          requested === "new"
            ? undefined
            : requested
              ? notes.find(({ id }) => id === requested)
              : notes[0];
        const [note, history] = selected
          ? await Promise.all([
              read<NoteRecord>(
                account.id,
                resource + "/" + selected.id,
                signal,
              ),
              historyPage(account.id, selected.id, undefined, signal),
            ])
          : [undefined, { items: [], nextCursor: null }];
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            timezone: account.timezone ?? "UTC",
            notes,
            note,
            history,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [attempt, wanted]);

  const owner = view.status === "ready" ? view.owner : null;
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const refresh = (event: Event) => {
      const capture = (event as CustomEvent<CaptureRecord>).detail;
      if (capture.kind !== "Note" || capture.owner !== owner) return;
      void readAll<NoteSummary>(resource, owner, controller.signal)
        .then((notes) => {
          if (!controller.signal.aborted)
            setView((current) =>
              current.status === "ready" && current.owner === owner
                ? { ...current, notes }
                : current,
            );
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setNotice("Note saved. Refresh to update the list.");
        });
    };
    window.addEventListener(captureSavedEvent, refresh);
    return () => {
      controller.abort();
      window.removeEventListener(captureSavedEvent, refresh);
    };
  }, [owner]);

  function open(selection?: string, message = "") {
    setNotice(message);
    setWanted(selection);
    const url = new URL(window.location.href);
    if (selection && selection !== "new")
      url.searchParams.set("note", selection);
    else url.searchParams.delete("note");
    window.history.replaceState(window.history.state, "", url);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/tasks">Tasks</Link>
          <Link href="/collections">Collections</Link>
          <Link href="/notes/search">Search notes</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Notes</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading notes…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to open your notes.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your notes.</p>
            <button
              type="button"
              onClick={() =>
                open(
                  wanted ??
                    new URLSearchParams(window.location.search).get("note") ??
                    undefined,
                )
              }
            >
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <Editor view={view} open={open} onSaved={open} />
        )}
      </div>
    </main>
  );
}
