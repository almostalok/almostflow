"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./ui-icon";
import styles from "./planner.module.css";

export function PlannerDialog({
  title,
  onClose,
  wide = true,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const heading = useId();
  useEffect(() => {
    const opener = document.activeElement;
    const element = ref.current;
    if (element && !element.open) element.showModal();
    closeButton.current?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      className={styles.dialog}
      data-wide={wide}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className={styles.dialogHeader}>
        <h2 id={heading}>{title}</h2>
        <button
          ref={closeButton}
          className={styles.quiet}
          onClick={onClose}
          type="button"
        >
          <Icon name="close" size={17} />
          {wide ? "Collapse" : "Close"}
        </button>
      </header>
      <div className={styles.dialogBody}>{children}</div>
    </dialog>
  );
}
