import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (!root) throw new Error("Missing desktop application root.");

createRoot(root).render(
  <StrictMode>
    <main>
      <h1>almostflow.</h1>
    </main>
  </StrictMode>,
);
