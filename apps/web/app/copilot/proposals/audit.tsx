import type { DailyPlanProposalAuditEvent as AuditEvent } from "@almostflow/contracts/copilot";
import { useEffect, useState } from "react";
import { readAll } from "../../execution-pages";
import styles from "../../tasks/workspace.module.css";
import chat from "../copilot.module.css";

function label(event: AuditEvent) {
  if (event.outcome === "SUCCEEDED")
    return event.action === "APPROVE"
      ? "Proposal approved"
      : "Applied to the daily plan draft";
  const action =
    event.action === "APPROVE" ? "Approval rejected" : "Application rejected";
  const reason: Record<typeof event.reason, string> = {
    PROPOSAL_APPROVAL_REQUIRED: "Approval is required",
    PROPOSAL_EXPIRED: "Proposal expired",
    PROPOSAL_EMPTY: "No tasks in the proposal",
    PROPOSAL_PLAN_STALE: "Daily plan changed",
    PROPOSAL_TASKS_STALE: "A proposed task changed",
    PROPOSAL_OPERATION_FAILED: "Temporary error",
  };
  return action + ". " + reason[event.reason];
}

export function ProposalAudit({
  owner,
  proposalId,
  onRegenerate,
  revision,
}: {
  owner: string;
  proposalId: string;
  revision: number;
  onRegenerate?: () => void;
}) {
  const [history, setHistory] = useState<AuditEvent[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void readAll<AuditEvent>(
      "/copilot/proposals/" + proposalId + "/audit",
      owner,
      signal,
    )
      .then((items) => {
        if (!signal.aborted) {
          setHistory(items);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt, owner, proposalId, revision]);

  return (
    <section className={chat.approval} aria-labelledby="proposal-activity">
      <h3 id="proposal-activity">Proposal activity</h3>
      {failed && (
        <div className={styles.notice}>
          <p role="alert">Couldn’t load proposal activity.</p>
          <button
            type="button"
            onClick={() => setAttempt((current) => current + 1)}
          >
            Try again
          </button>
        </div>
      )}
      {history ? (
        history.length ? (
          <ol className={styles.list}>
            {history.map((event) => (
              <li key={event.id}>
                <span>{label(event)}</span>
                <time dateTime={event.createdAt}>
                  {new Date(event.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p>No proposal activity yet.</p>
        )
      ) : (
        !failed && <p role="status">Loading proposal activity…</p>
      )}
      {onRegenerate &&
        history?.some(
          ({ reason }) =>
            reason === "PROPOSAL_EXPIRED" ||
            reason === "PROPOSAL_PLAN_STALE" ||
            reason === "PROPOSAL_TASKS_STALE",
        ) && (
          <button type="button" onClick={onRegenerate}>
            Prepare a fresh proposal
          </button>
        )}
    </section>
  );
}
