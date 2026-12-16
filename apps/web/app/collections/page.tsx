"use client";

import type {
  CollectionRecord,
  NoteSummary,
} from "@almostflow/contracts/knowledge";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readAll } from "../execution-pages";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

type Ready = {
  status: "ready";
  owner: string;
  collections: CollectionRecord[];
  current?: CollectionRecord;
  members: NoteSummary[];
  notes: NoteSummary[];
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
const resource = "/collections";

function CollectionsWorkspace({
  view,
  open,
}: {
  view: Ready;
  open: (id?: string, notice?: string) => void;
}) {
  const { owner, collections, current, members, notes } = view;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const draft = useRef<{ id: string; title: string }>(undefined);
  const path = current ? resource + "/" + current.id : resource;
  const memberIds = new Set(members.map(({ id }) => id));
  const available = notes.filter(({ id }) => !memberIds.has(id));

  async function write(
    endpoint: string,
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    options: {
      selected?: string;
      notice: string;
      body?: object;
      version?: string;
    },
  ) {
    setError("");
    setBusy(true);
    const { selected = current?.id, notice, body, version } = options;
    try {
      const response = await api(endpoint, {
        method,
        headers: {
          "X-Almostflow-Account": owner,
          ...(body && { "Content-Type": "application/json" }),
          ...(version && { "If-Match": `"${version}"` }),
        },
        body: body && JSON.stringify(body),
      });
      if (response.status === 409 || response.status === 404) {
        open(selected, "This record changed. Review the latest collection.");
        return;
      }
      if (!response.ok) throw new Error("Collection change failed");
      open(selected, notice);
    } catch {
      setError("Couldn’t save this change. Check the details and try again.");
    } finally {
      setBusy(false);
    }
  }

  function save(
    event: FormEvent<HTMLFormElement>,
    existing?: CollectionRecord,
  ) {
    event.preventDefault();
    const title = String(
      new FormData(event.currentTarget).get("title") ?? "",
    ).trim();
    if (!title) {
      setError("Enter a collection name.");
      return;
    }
    if (existing) {
      void write(path, "PATCH", {
        notice: "Collection renamed.",
        body: { title },
        version: existing.version,
      });
      return;
    }
    if (draft.current?.title !== title)
      draft.current = { id: crypto.randomUUID(), title };
    void write(resource, "POST", {
      selected: draft.current.id,
      notice: "Collection added.",
      body: draft.current,
    });
  }

  function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get("note") ?? "");
    if (id)
      void write(path + "/notes/" + id, "PUT", {
        notice: "Note added to collection.",
      });
  }

  return (
    <>
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      <div className={styles.grid} aria-busy={busy}>
        <section className={styles.card} aria-labelledby="collections-list">
          <h2 id="collections-list">Your collections</h2>
          <form className={styles.form} onSubmit={save}>
            <label htmlFor="collection-name">Collection name</label>
            <input
              id="collection-name"
              name="title"
              maxLength={160}
              required
              disabled={busy}
            />
            <button className={styles.primary} type="submit" disabled={busy}>
              Add collection
            </button>
          </form>
          {collections.length ? (
            <ul className={styles.list}>
              {collections.map((collection) => (
                <li key={collection.id}>
                  <strong>{collection.title}</strong>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={collection.id === current?.id}
                    aria-label={
                      (collection.id === current?.id ? "Viewing " : "View ") +
                      collection.title
                    }
                    onClick={() => {
                      if (collection.id !== current?.id) open(collection.id);
                    }}
                  >
                    {collection.id === current?.id ? "Viewing" : "View"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No collections yet.</p>
          )}
        </section>

        {current && (
          <section className={styles.card} aria-labelledby="collection-heading">
            <h2 id="collection-heading">{current.title}</h2>
            <p className={styles.muted}>
              {current.noteCount} {current.noteCount === 1 ? "note" : "notes"}
            </p>
            <div className={styles.controls}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setRenaming((value) => !value)}
              >
                Rename collection
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Delete this collection? Its notes will stay in your workspace.",
                    )
                  )
                    void write(path, "DELETE", {
                      selected: "",
                      notice: "Collection deleted.",
                      version: current.version,
                    });
                }}
              >
                Delete collection
              </button>
            </div>
            {renaming && (
              <form
                className={styles.form}
                onSubmit={(event) => save(event, current)}
              >
                <label htmlFor="collection-rename">New name</label>
                <input
                  id="collection-rename"
                  name="title"
                  defaultValue={current.title}
                  maxLength={160}
                  required
                  disabled={busy}
                />
                <button
                  className={styles.primary}
                  type="submit"
                  disabled={busy}
                >
                  Save name
                </button>
              </form>
            )}
            {available.length > 0 && (
              <form className={styles.form} onSubmit={addMember}>
                <label htmlFor="collection-note">Note to add</label>
                <select
                  name="note"
                  id="collection-note"
                  disabled={busy}
                  required
                >
                  <option value="">Choose a note</option>
                  {available.map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
                <button type="submit" disabled={busy}>
                  Add note
                </button>
              </form>
            )}
            {members.length ? (
              <ul className={styles.list}>
                {members.map((note) => (
                  <li key={note.id}>
                    <Link
                      href={"/notes?" + new URLSearchParams({ note: note.id })}
                    >
                      {note.title}
                    </Link>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={"Unlink " + note.title}
                      onClick={() =>
                        void write(path + "/notes/" + note.id, "DELETE", {
                          notice: "Note removed from collection.",
                        })
                      }
                    >
                      Unlink
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No notes in this collection.</p>
            )}
          </section>
        )}
      </div>
    </>
  );
}

export default function Collections() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [selection, setSelection] = useState<string>();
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
        const [collections, notes] = await Promise.all([
          readAll<CollectionRecord>(resource, account.id, signal),
          readAll<NoteSummary>("/notes", account.id, signal),
        ]);
        const current =
          collections.find(({ id }) => id === selection) ?? collections[0];
        const members = current
          ? await readAll<NoteSummary>(
              resource + "/" + current.id + "/notes",
              account.id,
              signal,
            )
          : [];
        if (!signal.aborted)
          setView({
            status: "ready",
            owner: account.id,
            collections,
            current,
            members,
            notes,
          });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [selection, attempt]);

  function open(id?: string, message = "") {
    setSelection(id);
    setNotice(message);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/notes">Notes</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Collections</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading collections…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to organize your notes.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your collections.</p>
            <button type="button" onClick={() => open(selection)}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <CollectionsWorkspace view={view} open={open} />
        )}
      </div>
    </main>
  );
}
