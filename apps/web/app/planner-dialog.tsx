"use client";

import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Icon } from "./ui-icon";
import { Brand } from "./brand";
import { WorkspaceLinks } from "./workspace-dock";
import styles from "./planner.module.css";

export function PlannerDialog({
  title,
  onClose,
  wide = true,
  children,
  workspace = false,
  returnFocus,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
  workspace?: boolean;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const heading = useId();
  useEffect(() => {
    const opener = returnFocus?.current ?? document.activeElement;
    const element = ref.current;
    if (element && !element.open) element.showModal();
    closeButton.current?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [returnFocus]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      className={styles.dialog}
      data-wide={wide}
      data-workspace={workspace}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      {workspace && (
        <div className={styles.dialogBrand}>
          <Brand href="/today" label="Almostflow today" />
        </div>
      )}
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
      {workspace && (
        <footer className={styles.dialogDock}>
          <WorkspaceLinks
            path={
              title === "Calendar"
                ? "/calendar"
                : title === "Habits"
                  ? "/habits"
                  : title === "To-do"
                    ? "/tasks"
                    : "/today"
            }
            onNavigate={onClose}
          />
        </footer>
      )}
    </dialog>
  );
}
