import type { ReactNode } from "react";
import { Brand } from "./brand";
import styles from "./tasks/workspace.module.css";

export function WorkspaceHeader({
  children,
  contentId = "workspace-content",
  quiet = false,
}: {
  children?: ReactNode;
  contentId?: string;
  quiet?: boolean;
}) {
  return (
    <>
      <a className={styles.skipLink} href={"#" + contentId}>
        Skip to content
      </a>
      <header className={styles.header} data-quiet={quiet}>
        <Brand href="/today" label="Almostflow today" large={quiet} />
        {children}
      </header>
    </>
  );
}
