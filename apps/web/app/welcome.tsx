"use client";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
  useScroll,
} from "framer-motion";
import { useEffect, useState, useRef, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Brand } from "./brand";
import { session } from "./identity-api";
import { PlannerPreview } from "./planner-preview";
import { Icon } from "./ui-icon";
import { Horizon } from "./horizon";
import { Walkthrough } from "./walkthrough";
import s from "./landing.module.css";

const links = [
  ["Overview", "overview"],
  ["Product tour", "planner-preview"],
  ["How it works", "workflow"],
  ["FAQ", "questions"],
] as const;
const questions = [
  [
    "Can I plan tomorrow before I log off?",
    "Yes. Pick up to three priorities, estimate how long they’ll take and check them against tomorrow’s calendar. Save the plan as a draft or approve it. You can reopen it later.",
  ],
  [
    "What happens when a meeting interrupts my focus?",
    "Today shows the time left before your next booking. Choose a shorter session, pause the timer, or take a timed break and resume when you’re ready.",
  ],
  [
    "How do I build a routine?",
    "Add a habit to your weekly timetable, choose the days and time, then check it off from Today. Switch between week and month views to see your consistency.",
  ],
  [
    "Can I use Almostflow on my phone?",
    "Open the web app in your phone’s browser. The mobile layout has a bottom navigation bar and the same planner tools. Keep Almostflow open for browser reminders. Notification permissions and battery settings can affect delivery.",
  ],
  [
    "What’s in Creator Studio?",
    "Set a 90-day goal, turn an idea into several posts, and block time to create them. Record publishing results manually and review what worked.",
  ],
];

function LocalTime() {
  const [time, setTime] = useState("");
  useEffect(() => {
    const update = () =>
      setTime(
        new Date().toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      );
    update();
    const id = setInterval(update, 15000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className={s.local}>
      <Icon name="clock" size={15} /> {time || "––:––"} <span>Local time</span>
    </span>
  );
}

export default function Welcome() {
  const router = useRouter();
  const [signed, setSigned] = useState(false);
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const [active, setActive] = useState("overview");
  const menu = useRef<HTMLButtonElement>(null);
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const quiet = mounted && !!reduce;
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!open) return;
    const nav = document.getElementById("landing-nav");
    nav?.querySelector("a")?.focus({ preventScroll: true });
    const close = () => setOpen(false);
    const query = window.matchMedia("(min-width:901px)");
    query.addEventListener("change", close);
    return () => query.removeEventListener("change", close);
  }, [open]);
  const { scrollYProgress } = useScroll();
  useEffect(() => {
    let current = true;
    const preview =
      new URLSearchParams(window.location.search).get("preview") === "1";
    void session()
      .then((account) => {
        if (!current || !account) return;
        if (preview) {
          setSigned(!!account.onboardingCompletedAt);
          return;
        }
        router.replace(account.onboardingCompletedAt ? "/today" : "/signin");
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [router]);
  useEffect(() => {
    const monitor = () => {
      let id: string = "overview";
      for (const [, slug] of links) {
        const el = document.getElementById(slug);
        if (el && el.getBoundingClientRect().top <= innerHeight * 0.36)
          id = slug;
      }
      setActive(id);
    };
    monitor();
    window.addEventListener("scroll", monitor, { passive: true });
    return () => window.removeEventListener("scroll", monitor);
  }, []);
  function jump(event: MouseEvent<HTMLAnchorElement>, slug: string) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    const section = document.getElementById(slug);
    if (!section) return;
    event.preventDefault();
    setOpen(false);
    window.history.replaceState(null, "", "#" + slug);
    section.focus({ preventScroll: true });
    if (slug === "overview") {
      window.scrollTo({ top: 0, behavior: quiet ? "instant" : "smooth" });
      return;
    }
    section.scrollIntoView({
      behavior: quiet ? "instant" : "smooth",
      block: "start",
    });
  }
  const start = signed ? "/today" : "/signin?start=1";
  return (
    <MotionConfig reducedMotion="user">
      <div
        className={s.shell}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            setOpen(false);
            menu.current?.focus();
          }
        }}
      >
        <header
          className={s.header}
          onBlur={(event) => {
            if (
              open &&
              event.relatedTarget &&
              !event.currentTarget.contains(event.relatedTarget)
            )
              setOpen(false);
          }}
        >
          <div className={s.inner}>
            <Brand href="#overview" />
            <nav aria-label="On this page" id="landing-nav" data-open={open}>
              {links.map(([title, id]) => (
                <a
                  key={id}
                  href={"#" + id}
                  onClick={(e) => jump(e, id)}
                  aria-current={active === id ? "location" : undefined}
                >
                  {title}
                  {active === id && (
                    <motion.span
                      aria-hidden="true"
                      className={s.indicator}
                      layoutId={quiet ? undefined : "landing-current"}
                      transition={{
                        type: "spring",
                        duration: 0.38,
                        bounce: 0.12,
                      }}
                    />
                  )}
                </a>
              ))}
            </nav>
            <div className={s.account}>
              {!signed && <Link href="/signin">Sign in</Link>}
              <Link className={s.smallAction} href={start}>
                {signed ? "Open planner" : "Get started"}
                <Icon name="arrow" size={16} />
              </Link>
              <button
                type="button"
                className={s.menu}
                ref={menu}
                aria-expanded={open}
                aria-controls="landing-nav"
                aria-label={open ? "Close navigation" : "Open navigation"}
                onClick={() => setOpen(!open)}
              >
                {open ? (
                  <Icon name="close" size={20} />
                ) : (
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 20 20"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 6h16M2 13h16"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    />
                  </svg>
                )}
              </button>
            </div>
          </div>
          {!quiet && (
            <motion.div
              className={s.progress}
              style={{ scaleX: scrollYProgress }}
            />
          )}
        </header>
        {open && (
          <div
            aria-hidden="true"
            className={s.scrim}
            onClick={() => setOpen(false)}
          />
        )}
        <main>
          <section className={s.hero} id="overview" tabIndex={-1}>
            <Horizon quiet={quiet} />
            <div className={s.inner}>
              <motion.div
                className={s.intro}
                initial={quiet ? false : "from"}
                animate="to"
                variants={{ to: { transition: { staggerChildren: 0.09 } } }}
              >
                <motion.div className={s.label} variants={rise}>
                  <i /> Personal workspace
                </motion.div>
                <h1>
                  <motion.span variants={rise}>One day.</motion.span>{" "}
                  <motion.span variants={rise}>
                    One clear <em>focus.</em>
                  </motion.span>
                </h1>
                <motion.p variants={rise}>
                  Plan your tasks, build routines and protect time for deep
                  work. All on one daily timeline.
                </motion.p>
                <motion.div className={s.actions} variants={rise}>
                  <Link className={s.open} href={start}>
                    {signed ? "Go to Today" : "Create your workspace"}
                    <Icon name="arrow" size={19} />
                  </Link>
                  <a
                    href="#planner-preview"
                    onClick={(e) => jump(e, "planner-preview")}
                  >
                    <Icon name="play" size={15} /> Explore the app
                  </a>
                </motion.div>
              </motion.div>
              <div className={s.baseline}>
                <a
                  href="#planner-preview"
                  onClick={(e) => jump(e, "planner-preview")}
                >
                  <Icon name="arrow" size={16} />
                  Scroll to explore
                </a>
                <LocalTime />
              </div>
            </div>
          </section>
          <PlannerPreview quiet={quiet} />
          <Walkthrough quiet={quiet} />
          <section className={s.faq} id="questions" tabIndex={-1}>
            <div className={s.inner}>
              <div>
                <div className={s.label}>
                  <i /> FAQ
                </div>
                <h2>
                  Good to know<em>.</em>
                </h2>
              </div>
              <div className={s.questions}>
                {questions.map(([q, a], i) => (
                  <motion.div
                    key={q}
                    initial={quiet ? false : { y: 20 }}
                    whileInView={{ y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{
                      duration: 0.5,
                      delay: i * 0.045,
                      ease: "easeOut",
                    }}
                  >
                    <h3>
                      <button
                        aria-controls={"answer-" + i}
                        aria-expanded={answer === i}
                        onClick={() => setAnswer(answer === i ? null : i)}
                      >
                        {q}
                        <motion.span
                          animate={{ rotate: answer === i ? 45 : 0 }}
                          aria-hidden="true"
                        >
                          <Icon name="add" size={22} />
                        </motion.span>
                      </button>
                    </h3>
                    <div id={"answer-" + i}>
                      <AnimatePresence initial={false}>
                        {answer === i && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: quiet ? 0 : 0.28 }}
                            style={{ overflow: "hidden" }}
                          >
                            <p>{a}</p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </section>
          <section className={s.outro}>
            <motion.div
              className={s.inner}
              initial={quiet ? false : { y: 24 }}
              whileInView={{ y: 0 }}
              viewport={{ once: true }}
            >
              <h2>
                What’s your first priority<em>?</em>
              </h2>
              <Link className={s.open} href={start}>
                {signed ? "Open your planner" : "Start planning"}{" "}
                <Icon name="arrow" size={19} />
              </Link>
            </motion.div>
          </section>
        </main>
        <footer className={s.inner}>
          <Brand label="Almostflow" href="#overview" />
          <a href="#overview" onClick={(e) => jump(e, "overview")}>
            Back to top <Icon name="arrow" size={16} />
          </a>
        </footer>
      </div>
    </MotionConfig>
  );
}
const rise = {
  from: { opacity: 0, y: 24 },
  to: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.72, ease: [0.2, 0.7, 0.2, 1] as const },
  },
};
