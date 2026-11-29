import { useState } from "react";
import { FaXmark } from "react-icons/fa6";

const CHOICES = [
  ["now", "Fix and resubmit now"],
  ["later", "Resubmit after a waiting period"],
  ["never", "Final: cannot apply again"],
];

/** What will happen to the applicant's fee under the chosen option. */
function feeEffect(application, choice) {
  if (!choice) return "";
  if (application.feeStatus === "paid") {
    const amount = `₦${Number(application.feeAmount || 0).toLocaleString("en-NG")}`;
    return choice === "never"
      ? `The ${amount} fee they paid will be listed for the office to refund. No money is sent automatically.`
      : `The ${amount} fee they paid still counts. They will not pay again.`;
  }
  return choice === "never" ? "" : "They sent this without a fee, so resubmitting is free.";
}

/** Asks for the reason and whether the applicant may apply again. */
function RejectApplicationModal({ application, onClose, onReject }) {
  const [reason, setReason] = useState("");
  const [choice, setChoice] = useState("");
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const waitDays = Number(days);
  const ready =
    reason.trim().length >= 3 &&
    choice &&
    (choice !== "later" || (Number.isInteger(waitDays) && waitDays >= 1 && waitDays <= 365));
  const effect = feeEffect(application, choice);

  const submit = async (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await onReject({
        status: "rejected",
        rejectionReason: reason.trim(),
        reapply: choice,
        ...(choice === "later" ? { reapplyAfterDays: waitDays } : {}),
      });
    } catch (err) {
      setError(err.message || "Could not reject this application.");
      setBusy(false);
    }
  };

  return (
    <div className="admin-action-modal-backdrop" onMouseDown={() => !busy && onClose()}>
      <form
        className="admin-action-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-application-title"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <div className="admin-action-modal-header">
          <div>
            <p className="admin-action-modal-eyebrow">Membership application</p>
            <h3 id="reject-application-title">Reject {application.fullName || "application"}</h3>
          </div>
          <button
            type="button"
            className="admin-action-modal-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
          >
            <FaXmark />
          </button>
        </div>

        <div className="admin-action-modal-body">
          <label className="admin-action-modal-label">
            Reason (the applicant will see this)
            <textarea
              rows={3}
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              placeholder="For example: the passport photograph is not clear."
              disabled={busy}
              autoFocus
            />
          </label>

          <fieldset className="reject-choices" disabled={busy}>
            <legend>Can they apply again?</legend>
            {CHOICES.map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="reapply"
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          {choice === "later" && (
            <label className="admin-action-modal-label">
              Waiting period in days (1 to 365)
              <input
                type="number"
                min="1"
                max="365"
                step="1"
                value={days}
                onChange={(event) => setDays(event.target.value)}
                disabled={busy}
              />
            </label>
          )}

          {effect && <p className="reject-fee-effect">{effect}</p>}
          {error && (
            <div className="admin-action-modal-warning" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="admin-action-modal-footer">
          <button
            type="button"
            className="admin-action-modal-cancel"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="admin-action-modal-confirm danger"
            disabled={!ready || busy}
          >
            {busy ? "Rejecting..." : "Reject application"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default RejectApplicationModal;
