import {
  dailyPlanProposalApprovalSchema,
  dailyPlanProposalReceiptSchema,
  type DailyPlanProposal,
  type DailyPlanProposalApproval as Approval,
} from "@almostflow/contracts/copilot";
import { useState } from "react";
import { api } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";
import chat from "../copilot.module.css";
import { ProposalAudit } from "./audit";

function failure(code?: string) {
  switch (code) {
    case "PROPOSAL_EXPIRED":
      return "This proposal expired. Generate a new one.";
    case "PROPOSAL_EMPTY":
      return "This proposal has no tasks to apply.";
    case "PROPOSAL_PLAN_STALE":
      return "The daily plan changed. Generate a new proposal to review the current plan.";
    case "PROPOSAL_TASKS_STALE":
      return "A proposed task changed. Generate a new proposal to review the current tasks.";
    case "PROPOSAL_APPROVAL_REQUIRED":
      return "Approve this proposal before applying it.";
    default:
      return "Couldn’t update this proposal. Try again.";
  }
}

export function ProposalApproval({
  owner,
  proposal,
  onRegenerate,
  onChange,
}: {
  owner: string;
  proposal: DailyPlanProposal;
  onChange: (id: string, approval: Approval) => void;
  onRegenerate: () => void;
}) {
  const [busy, setBusy] = useState<"approve" | "apply">();
  const [error, setError] = useState("");

  const [notice, setNotice] = useState("");
  const [auditRevision, setAuditRevision] = useState(0);
  const { approval } = proposal;

  async function submit(action: "approve" | "apply") {
    setBusy(action);
    setError("");

    setNotice("");
    try {
      const response = await api(
        "/copilot/proposals/" + proposal.id + "/" + action,
        {
          method: "POST",
          headers: { "X-Almostflow-Account": owner },
        },
      );
      if (!response.ok) {
        const problem: { error?: { code?: string } } = await response.json();
        const code = problem.error?.code;
        setError(failure(code));
        return;
      }
      const { data } = await response.json();
      if (action === "approve") {
        onChange(proposal.id, dailyPlanProposalApprovalSchema.parse(data));
        setNotice("Proposal approved.");
      } else if (approval) {
        onChange(proposal.id, {
          ...approval,
          receipt: dailyPlanProposalReceiptSchema.parse(data),
        });
        setNotice("Proposal applied to the daily plan draft.");
      }
    } catch {
      setError(failure());
    } finally {
      setAuditRevision((current) => current + 1);
      setBusy(undefined);
    }
  }

  const audit = (
    <ProposalAudit
      owner={owner}
      proposalId={proposal.id}
      revision={auditRevision}
      onRegenerate={approval?.receipt ? undefined : onRegenerate}
    />
  );
  if (!proposal.items.length) return audit;

  return (
    <>
      <div className={chat.approval}>
        <h3>Approval</h3>
        {error && (
          <p role="alert" className={styles.notice}>
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {approval?.receipt ? (
          <p>Applied to draft version {approval.receipt.plan.version}.</p>
        ) : proposal.basePlanApprovedAt ? (
          <p>
            The daily plan was already approved when this proposal was created.
          </p>
        ) : (
          <>
            <p className={styles.muted}>
              {proposal.basePlanVersion > 0
                ? "Applying this proposal replaces the draft for " +
                  proposal.day +
                  "."
                : "Applying this proposal creates a draft for " +
                  proposal.day +
                  "."}
            </p>
            {approval ? (
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy}
                onClick={() => void submit("apply")}
              >
                {busy === "apply"
                  ? "Applying…"
                  : proposal.basePlanVersion > 0
                    ? "Replace daily plan draft"
                    : "Apply to daily plan draft"}
              </button>
            ) : (
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy}
                onClick={() => void submit("approve")}
              >
                {busy === "approve" ? "Approving…" : "Approve proposal"}
              </button>
            )}
          </>
        )}
      </div>
      {audit}
    </>
  );
}
