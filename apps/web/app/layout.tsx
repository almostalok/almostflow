import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@almostflow/design-tokens/theme.css";
import "@fontsource/instrument-serif/latin-400.css";
import "./workday.css";
import "./meadow.css";
import "./workspace.css";
import { WorkspaceFrame } from "./workspace-dock";

export const metadata: Metadata = {
  title: "almostflow.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WorkspaceFrame>{children}</WorkspaceFrame>
      </body>
    </html>
  );
}
