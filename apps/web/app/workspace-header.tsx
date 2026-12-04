import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./ui-icon";
import styles from "./tasks/workspace.module.css";

export function WorkspaceHeader({
  children,
  contentId = "workspace-content",
}: {
  children: ReactNode;
  contentId?: string;
}) {
  return (
    <>
      <a className={styles.skipLink} href={"#" + contentId}>
        Skip to content
      </a>
      <header className={styles.header}>
        <Link
          href="/today"
          className={styles.wordmark}
          aria-label="Almostflow today"
        >
          <span className={styles.brandMark}>
            <Icon name="brand" size={18} />
          </span>
          <span>almostflow.</span>
        </Link>
        {children}
      </header>
    </>
  );
}
