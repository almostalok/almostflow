import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "./brand";
import { PlannerPreview } from "./planner-preview";
import { Icon } from "./ui-icon";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: "Almostflow · Your daily planner",
  description: "Plan your day with an agenda, calendar, and to-do list.",
};

export default function Home() {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Brand />
        <nav aria-label="About Almostflow">
          <a href="#planner-preview">Preview</a>
          <Link href="/signin">Sign in</Link>
        </nav>
      </header>
      <main>
        <section className={styles.hero} aria-labelledby="welcome-title">
          <h1 id="welcome-title">
            Make time for <em>what matters.</em>
          </h1>
          <div className={styles.intro}>
            <p>
              Plan tomorrow tonight. Give your best hours to creating, and see
              what you publish each week.
            </p>
            <Link href="/signin" className={styles.primary}>
              Open Almostflow <Icon name="next" size={18} />
            </Link>
          </div>
        </section>
        <PlannerPreview />
      </main>
    </div>
  );
}
