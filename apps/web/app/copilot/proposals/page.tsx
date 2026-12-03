"use client";

import {
  dailyPlanProposalCreateSchema,
  dailyPlanProposalSchema,
  MIN_PROPOSAL_BUDGET_MINUTES,
  MAX_PROPOSAL_BUDGET_MINUTES,
  type DailyPlanProposal as Proposal,
} from "@almostflow/contracts/copilot";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { calendarDay } from "../../calendar/local-time";
import { readAll } from "../../execution-pages";
import { api, session } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";
import chat from "../copilot.module.css";
import { ProposalApproval } from "./approval";

type View =
  | { status: "loading" | "signedOut" | "error" }
  | { status: "ready"; owner: string; proposals: Proposal[] };

const resource = "/copilot/proposals";

export default function PlanProposals() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [day, setDay] = useState("");
  const [budget, setBudget] = useState("90");
  const [active, setActive] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const dateField = useRef<HTMLInputElement>(null);
  const pending = useRef<{ id: string; day: string; minutes: number }>(
    undefined,
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const proposals = await readAll<Proposal>(resource, account.id, signal);
        if (!signal.aborted) {
          setView({ status: "ready", owner: account.id, proposals });
          setDay(
            (saved) =>
              saved || calendarDay(new Date(), account.timezone ?? "UTC"),
          );
        }
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || view.status !== "ready") return;
    const minutes = Number(budget);
    if (
      !day ||
      !Number.isInteger(minutes) ||
      minutes < MIN_PROPOSAL_BUDGET_MINUTES ||
      minutes > MAX_PROPOSAL_BUDGET_MINUTES
    ) {
      setError("Choose a date and a budget between 15 and 720 minutes.");
      return;
    }
    if (pending.current?.day !== day || pending.current.minutes !== minutes)
      pending.current = { id: crypto.randomUUID(), day, minutes };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api(resource, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Almostflow-Account": view.owner,
        },
        body: JSON.stringify(
          dailyPlanProposalCreateSchema.parse({
            id: pending.current.id,
            day,
            budgetMinutes: minutes,
          }),
        ),
      });
      if (!response.ok) throw new Error("Proposal creation failed");
      const data = dailyPlanProposalSchema.parse((await response.json()).data);
      setView((state) =>
        state.status === "ready"
          ? {
              ...state,
              proposals: [
                data,
                ...state.proposals.filter(({ id }) => id !== data.id),
              ],
            }
          : state,
      );
      setActive(data.id);
      pending.current = undefined;
      setNotice("Plan proposal created.");
    } catch {
      setError("Couldn’t create the proposal. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const proposals = view.status === "ready" ? view.proposals : [];
  const selected = proposals.find(({ id }) => id === active) ?? proposals[0];
  const allocated =
    selected?.items.reduce((total, item) => total + item.plannedMinutes, 0) ??
    0;

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/">
          almostflow.
        </Link>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/copilot">Copilot</Link>
          <Link href="/plan">Daily plan</Link>
        </nav>
      </header>
      <div className={styles.content}>
        <h1>Plan proposals</h1>
        {view.status === "loading" && (
          <p role="status">Loading saved proposals…</p>
        )}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to generate a plan proposal.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load your plan proposals.</p>
            <button
              type="button"
              onClick={() => {
                setView({ status: "loading" });
                setAttempt((current) => current + 1);
              }}
            >
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <div className={chat.layout}>
            <section className={styles.card} aria-labelledby="new-proposal">
              <h2 id="new-proposal">New proposal</h2>
              <form
                className={styles.form}
                onSubmit={(event) => void generate(event)}
              >
                <label htmlFor="proposal-day">Plan date</label>
                <input
                  ref={dateField}
                  id="proposal-day"
                  type="date"
                  required
                  value={day}
                  disabled={busy}
                  onChange={(event) => setDay(event.target.value)}
                />
                <label htmlFor="proposal-budget">Time budget in minutes</label>
                <input
                  id="proposal-budget"
                  type="number"
                  min={MIN_PROPOSAL_BUDGET_MINUTES}
                  max={MAX_PROPOSAL_BUDGET_MINUTES}
                  required
                  value={budget}
                  disabled={busy}
                  onChange={(event) => setBudget(event.target.value)}
                />
                <button
                  className={styles.primary}
                  type="submit"
                  disabled={busy}
                >
                  Generate proposal
                </button>
              </form>
              {busy && <p role="status">Preparing your proposal…</p>}
              {error && (
                <p className={styles.notice} role="alert">
                  {error}
                </p>
              )}
            </section>
            <section className={styles.card} aria-labelledby="saved-proposals">
              <h2 id="saved-proposals">Saved proposals</h2>
              {notice && <p role="status">{notice}</p>}
              {selected ? (
                <>
                  <div className={styles.form}>
                    <label htmlFor="proposal-selection">
                      Review a proposal
                    </label>
                    <select
                      id="proposal-selection"
                      value={selected.id}
                      onChange={(event) => {
                        setActive(event.target.value);
                        setNotice("");
                      }}
                    >
                      {proposals.map((proposal) => (
                        <option key={proposal.id} value={proposal.id}>
                          {proposal.day} · {proposal.budgetMinutes} min ·{" "}
                          {new Date(proposal.createdAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className={styles.muted}>
                    {allocated} of {selected.budgetMinutes} minutes allocated
                  </p>
                  {selected.items.length ? (
                    <ol className={styles.list}>
                      {selected.items.map((item) => (
                        <li key={item.taskId}>
                          <span>{item.title}</span>
                          <span>{item.plannedMinutes} min</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>No open tasks available for this proposal.</p>
                  )}
                  <ProposalApproval
                    key={selected.id}
                    owner={view.owner}
                    proposal={selected}
                    onRegenerate={() => {
                      setDay(selected.day);
                      setBudget(String(selected.budgetMinutes));
                      setError("");
                      dateField.current?.focus();
                    }}
                    onChange={(proposalId, approval) =>
                      setView((state) =>
                        state.status === "ready"
                          ? {
                              ...state,
                              proposals: state.proposals.map((proposal) =>
                                proposal.id === proposalId
                                  ? { ...proposal, approval }
                                  : proposal,
                              ),
                            }
                          : state,
                      )
                    }
                  />
                  <p>
                    <Link href={"/plan?day=" + selected.day}>
                      View daily plan
                    </Link>
                  </p>
                </>
              ) : (
                <p>No saved proposals yet.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
