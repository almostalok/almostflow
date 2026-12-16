"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Brand } from "./brand";
import { session } from "./identity-api";
import { PlannerPreview } from "./planner-preview";
import { Icon } from "./ui-icon";
import styles from "./landing.module.css";

export default function Welcome() {
  const router = useRouter();
  useEffect(() => {
    let current = true;
    void session()
      .then((account) => {
        if (current && account)
          router.replace(account.onboardingCompletedAt ? "/today" : "/signin");
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [router]);
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Brand />
        <Link href="/signin">
          Sign in <Icon name="arrow" size={16} />
        </Link>
      </header>
      <main>
        <section className={styles.hero}>
          <h1>
            One day.
            <br />
            <span>One clear focus.</span>
          </h1>
          <p>
            Plan tomorrow’s priorities, protect time to create, and keep your
            routines in sight.
          </p>
          <Link className={styles.open} href="/signin?start=1">
            Create your workspace <Icon name="arrow" size={18} />
          </Link>
        </section>
        <PlannerPreview />
      </main>
    </div>
  );
}
