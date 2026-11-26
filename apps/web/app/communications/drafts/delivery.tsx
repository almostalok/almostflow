import {
  SIMULATED_SEND_SCOPE,
  SEND_APPROVAL_TTL_MINUTES,
  emailDraftDeliverySchema,
  emailSendConsentSchema,
  emailSendApprovalSchema,
  emailSendReceiptSchema,
  type EmailDraft,
  type EmailDraftDelivery as Delivery,
} from "@almostflow/contracts/communications";
import { useEffect, useState } from "react";
import { api } from "../../identity-api";
import styles from "../../tasks/workspace.module.css";
import mail from "../communications.module.css";

const errors: Record<string, string> = {
  SEND_CONSENT_CONFLICT:
    "Delivery consent changed. Review the current setting.",
  SEND_UNAVAILABLE: "Simulated delivery is unavailable.",
  SEND_CONSENT_REQUIRED:
    "Enable simulated delivery before approving or sending.",
  SEND_APPROVAL_REQUIRED: "Approve this draft version before sending it.",
  SEND_APPROVAL_EXPIRED: "Approval expired. Approve the draft again.",
  DRAFT_INCOMPLETE: "Add a recipient, subject, and message before approving.",
  SIMULATED_SEND_FAILED:
    "The simulation failed. You can retry this approved draft.",
  VERSION_CONFLICT: "The draft changed. Reopen it before approving or sending.",
};

export function DraftDelivery({
  owner,
  draft,
  dirty,
}: {
  owner: string;
  draft: EmailDraft;
  dirty: boolean;
}) {
  const resource = "/communications/drafts/" + draft.id + "/delivery";
  const [state, setState] = useState<Delivery>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const complete =
    draft.recipients.length > 0 &&
    !!draft.subject.trim() &&
    !!draft.body.trim();

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await api(resource, {
          signal: controller.signal,
          headers: { "X-Almostflow-Account": owner },
        });
        if (!response.ok) throw new Error("Delivery settings unavailable");
        const data = emailDraftDeliverySchema.parse(
          (await response.json()).data,
        );
        if (!controller.signal.aborted) setState(data);
      } catch {
        if (!controller.signal.aborted)
          setError("Couldn’t load delivery settings.");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, owner, resource]);

  async function action(name: "enable" | "revoke" | "approve" | "send") {
    if (!state || busy) return;
    const consentChange = name === "enable" || name === "revoke";
    if (!consentChange && (dirty || state.draftVersion !== draft.version))
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api(
        consentChange ? "/communications/send/consent" : resource + "/" + name,
        {
          method: consentChange ? "PUT" : "POST",
          headers: {
            "X-Almostflow-Account": owner,
            ...(consentChange
              ? { "Content-Type": "application/json" }
              : { "If-Match": '"' + draft.version + '"' }),
          },
          body: consentChange
            ? JSON.stringify({
                version: state.version,
                scope: name === "enable" ? SIMULATED_SEND_SCOPE : null,
              })
            : undefined,
        },
      );
      const payload = await response.json();
      if (!response.ok) {
        const code: string = payload.error?.code ?? "";
        setError(
          errors[code] ?? "Couldn’t update simulated delivery. Try again.",
        );
        setAttempt((value) => value + 1);
        return;
      }
      const { data } = payload;
      if (consentChange) {
        setState({
          ...state,
          ...emailSendConsentSchema.parse(data),
          approval: name === "revoke" ? null : state.approval,
        });
        setNotice(
          name === "enable"
            ? "Simulated delivery enabled."
            : "Simulated delivery access revoked.",
        );
      } else if (name === "approve") {
        setState({ ...state, approval: emailSendApprovalSchema.parse(data) });
        setNotice("Draft approved for simulation.");
      } else {
        setState({ ...state, receipt: emailSendReceiptSchema.parse(data) });
        setNotice("Simulated delivery recorded.");
      }
    } catch {
      setError("Couldn’t update simulated delivery. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={mail.delivery} aria-labelledby="draft-delivery">
      <h3 id="draft-delivery">Simulated delivery</h3>
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!state ? (
        error ? (
          <button
            type="button"
            onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}
          >
            Retry
          </button>
        ) : (
          <p role="status">Loading delivery settings…</p>
        )
      ) : (
        <>
          {state.receipt && (
            <p>
              Delivery recorded for draft version {state.receipt.draftVersion}.
            </p>
          )}
          {state.draftVersion !== draft.version && (
            <p role="status">
              The saved draft changed. Reopen it to review the current version.
            </p>
          )}
          {!state.available && (
            <p>The delivery fixture is currently unavailable.</p>
          )}
          {state.available && !state.consent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void action("enable")}
            >
              Enable simulated delivery
            </button>
          )}
          {state.consent && (
            <div className={styles.controls}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void action("revoke")}
              >
                Revoke simulated delivery access
              </button>
              {state.available &&
                !state.receipt &&
                (state.approval ? (
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={
                      busy || dirty || state.draftVersion !== draft.version
                    }
                    onClick={() => void action("send")}
                  >
                    Simulate send
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={
                      busy ||
                      dirty ||
                      !complete ||
                      state.draftVersion !== draft.version
                    }
                    onClick={() => void action("approve")}
                  >
                    Approve draft for simulation
                  </button>
                ))}
            </div>
          )}
          {state.available &&
            state.consent &&
            !state.receipt &&
            (dirty ? (
              <p className={styles.muted}>
                Save your changes before approving or sending.
              </p>
            ) : !complete ? (
              <p className={styles.muted}>
                Add a recipient, subject, and message before approving.
              </p>
            ) : !state.approval ? (
              <p className={styles.muted}>
                Approval applies to the saved draft and expires after{" "}
                {SEND_APPROVAL_TTL_MINUTES} minutes.
              </p>
            ) : null)}
        </>
      )}
    </section>
  );
}
