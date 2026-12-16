"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BrandMark } from "./brand";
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
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = workspaceGroups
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
        <div className={styles.header}>
          <div className={styles.heading}>
            <span className={styles.mark}>
              <BrandMark size={20} />
            </span>
            <h2 id="workspace-menu-title">Go to page</h2>
          </div>
          <button
            type="button"
            className={styles.close}
            aria-label="Close workspace menu"
            onClick={dismiss}
          >
            <Icon name="close" size={19} />
          </button>
        </div>
        <label className={styles.search}>
          <Icon name="search" size={18} />
          <input
            ref={search}
            type="search"
            aria-label="Find a workspace page"
            value={query}
            maxLength={120}
            placeholder="Find a workspace page"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <nav aria-label="Workspace pages" className={styles.pages}>
          {groups.length ? (
            <div className={styles.groups}>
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
                            <span className={styles.current}>Current</span>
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
            <kbd>Enter</kbd> Open
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </footer>
      </div>
    </dialog>
  );
}
