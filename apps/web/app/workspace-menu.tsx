"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { Icon } from "./ui-icon";
import { workspaceGroups } from "./workspace-pages";
import styles from "./workspace-menu.module.css";

export function WorkspaceMenu({
  path,
  onDismiss,
  onNavigate,
  onCapture,
  onCustomize,
}: {
  path: string;
  onDismiss: () => void;
  onNavigate: () => void;
  onCapture: () => void;
  onCustomize?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [section, select] = useState("All");
  function filter(next: string) {
    select(next);
    setQuery("");
    search.current?.focus();
    dialog.current?.querySelector("nav")?.scrollTo(0, 0);
  }
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = workspaceGroups
    .filter(
      (group) => section === "All" || terms.length || group.label === section,
    )
    .map((group) => ({
      ...group,
      pages: group.pages.filter((page) => {
        const value =
          `${page.label} ${page.keywords ?? ""} ${group.label}`.toLowerCase();
        return terms.every((term) => value.includes(term));
      }),
    }))
    .filter((group) => group.pages.length);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    search.current?.focus();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onDismiss();
  }

  function keyboard(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      return;
    }
    const links = Array.from(
      event.currentTarget.querySelectorAll<HTMLAnchorElement>("nav a"),
    );
    const index = links.findIndex((entry) => entry === document.activeElement);
    if (
      event.target === search.current &&
      event.key === "Enter" &&
      links.length
    ) {
      event.preventDefault();
      links[0].click();
    } else if (event.key === "ArrowDown" && links.length) {
      event.preventDefault();
      links[Math.min(index + 1, links.length - 1)].focus();
    } else if (event.key === "ArrowUp" && index >= 0) {
      event.preventDefault();
      (links[index - 1] ?? search.current)?.focus();
    }
  }

  return (
    <dialog
      id="workspace-more"
      className={styles.dialog}
      ref={dialog}
      aria-labelledby="workspace-menu-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
      onKeyDown={keyboard}
    >
      <div className={styles.surface}>
        <h2 id="workspace-menu-title" className={styles.srOnly}>
          Go to page
        </h2>
        <div className={styles.header}>
          <label className={styles.search}>
            <Icon name="search" size={18} />
            <input
              ref={search}
              type="search"
              aria-label="Find a workspace page"
              value={query}
              maxLength={120}
              placeholder="Search workspace…"
              onChange={(event) => {
                setQuery(event.target.value);
                select("All");
                dialog.current?.querySelector("nav")?.scrollTo(0, 0);
              }}
            />
          </label>
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => filter("All")}
            >
              Clear
            </button>
          )}
          <button
            type="button"
            className={styles.close}
            aria-label="Close workspace menu"
            onClick={dismiss}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className={styles.filters} role="group" aria-label="Filter pages">
          {["All", ...workspaceGroups.map((g) => g.label)].map((label) => (
            <button
              type="button"
              aria-pressed={label === section}
              key={label}
              onClick={() => filter(label)}
            >
              {label === "Writing and account" ? "More" : label}
            </button>
          ))}
        </div>
        <nav aria-label="Workspace pages" className={styles.pages}>
          {groups.length ? (
            <div
              className={styles.groups}
              data-single={groups.length === 1 || !!terms.length}
            >
              {groups.map(({ label, pages }) => (
                <section key={label} aria-label={label}>
                  <h3>{label}</h3>
                  <ul>
                    {pages.map(({ label, href, icon }) => (
                      <li key={href}>
                        <Link
                          href={href}
                          aria-current={path === href ? "page" : undefined}
                          onClick={() => {
                            dialog.current?.close();
                            onNavigate();
                          }}
                          prefetch={false}
                        >
                          <Icon name={icon} size={17} />
                          <span>{label}</span>
                          {path === href && (
                            <span className={styles.current} aria-hidden="true">
                              <Icon name="check" size={16} />
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <p role="status" className={styles.empty}>
              No pages match that search.
            </p>
          )}
        </nav>
        <footer className={styles.shortcuts}>
          <button
            type="button"
            onClick={() => {
              dialog.current?.close();
              onCapture();
            }}
          >
            <Icon name="add" size={16} /> Quick capture
          </button>
          {onCustomize && (
            <button
              type="button"
              onClick={() => {
                dialog.current?.close();
                onCustomize();
              }}
            >
              <Icon name="customize" size={16} /> Customize Today
            </button>
          )}
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> Move
          </span>
          <span>
            <kbd>↵</kbd> Open
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </footer>
      </div>
    </dialog>
  );
}
