"use client";

import {
  noteSearchResultSchema,
  noteSearchTextSchema,
  type NoteSearchResult,
} from "@almostflow/contracts/knowledge";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, session } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";

type Results =
  | { state: "idle" | "loading" | "error" | "signedOut" }
  | ({ state: "ready" } & NoteSearchResult);

export default function SearchNotes() {
  const [input, setInput] = useState("");
  const [validation, setValidation] = useState("");
  const [request, setRequest] = useState<{ query: string }>();
  const [results, setResults] = useState<Results>({ state: "idle" });

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function search(query: string) {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setResults({ state: "signedOut" });
          return;
        }
        const params = new URLSearchParams({ q: query });
        const response = await api("/notes/search?" + params, {
          headers: { "X-Almostflow-Account": account.id },
          signal,
        });
        if (!response.ok) throw new Error("Search failed");
        const { data } = await response.json();
        const parsed = noteSearchResultSchema.parse(data);
        if (!signal.aborted) setResults({ state: "ready", ...parsed });
      } catch {
        if (!signal.aborted) setResults({ state: "error" });
      }
    }
    void search(request.query);
    return () => controller.abort();
  }, [request]);

  function run(query: string) {
    setResults({ state: "loading" });
    setRequest({ query });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = noteSearchTextSchema.safeParse(input);
    if (!query.success) {
      setValidation("Enter a word or number to search.");
      return;
    }
    setValidation("");
    run(query.data);
  }

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/">
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/notes">Notes</Link>
          <Link href="/collections">Collections</Link>
        </nav>
      </header>
      <div className={styles.content}>
        <h1>Search notes</h1>
        <section className={styles.card} aria-label="Note search">
          <form className={styles.form} role="search" onSubmit={submit}>
            <label htmlFor="note-query">Title or note text</label>
            <div className={styles.controls}>
              <input
                id="note-query"
                type="search"
                value={input}
                maxLength={120}
                required
                onChange={(event) => {
                  setInput(event.target.value);
                  setValidation("");
                }}
              />
              <button
                className={styles.primary}
                type="submit"
                disabled={!input.trim()}
              >
                Search
              </button>
            </div>
          </form>
          {validation && <p role="alert">{validation}</p>}
          {results.state === "loading" && <p role="status">Searching notes…</p>}
          {results.state === "signedOut" && (
            <p>
              <Link href="/signin">Sign in</Link> to search your notes.
            </p>
          )}
          {results.state === "error" && (
            <div className={styles.notice}>
              <p role="alert">Couldn’t search your notes.</p>
              <button
                type="button"
                onClick={() => request && run(request.query)}
              >
                Try again
              </button>
            </div>
          )}
          {results.state === "ready" &&
            (results.items.length ? (
              <div>
                <h2>Results</h2>
                <p role="status">
                  {results.hasMore && "Showing the first "}
                  {results.items.length}{" "}
                  {results.items.length === 1 ? "match" : "matches"} for “
                  {request?.query}”
                </p>
                <ul className={styles.list}>
                  {results.items.map(({ id, title }) => (
                    <li key={id}>
                      <Link href={"/notes?note=" + id}>{title}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p role="status">No notes matched “{request?.query}”.</p>
            ))}
        </section>
      </div>
    </main>
  );
}
