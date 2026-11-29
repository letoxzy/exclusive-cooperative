import { useState, useEffect, useCallback } from "react";
import request from "../../utils/api";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../utils/adminAccess";
import { naira, when } from "./adminFormat";
import "../../styles/admin-services.css";

// The office's on/off switch for the paid membership application.
function MembershipFeePanel({ token }) {
  const { user } = useAuth();
  const canManage = hasPermission(user, "membership.fee");

  const [info, setInfo] = useState(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const apply = (data) => {
    setInfo(data);
    setAmount(data.amount ? String(data.amount) : "");
  };

  const load = useCallback(async () => {
    setError("");
    try {
      apply(await request("/admin/membership-fee", { token }));
    } catch (err) {
      setError(err.message || "Failed to load the membership fee.");
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (body, doneText) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      apply(await request("/admin/membership-fee", { method: "PATCH", token, body }));
      setNotice(doneText);
    } catch (err) {
      setError(err.message || "Failed to update the membership fee.");
    } finally {
      setBusy(false);
    }
  };

  // Only records that the refund was made. It does not send any money.
  const markRefunded = async (item) => {
    if (
      !window.confirm(
        `Have you already refunded ${naira(item.amountPaid)} (${item.reference}) in Paystack? This only records it; no money is sent from here.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      apply(
        await request(
          `/admin/membership-fee/refunds/${encodeURIComponent(item.reference)}/done`,
          { method: "POST", token, body: {} },
        ),
      );
      setNotice("Refund recorded.");
    } catch (err) {
      setError(err.message || "Failed to record the refund.");
      load();
    } finally {
      setBusy(false);
    }
  };

  if (!info) {
    return error ? (
      <div className="svc-alert error">
        {error}{" "}
        <button type="button" className="svc-save" onClick={load}>
          Try again
        </button>
      </div>
    ) : null;
  }

  const typed = Number(amount);
  const validAmount = Number.isFinite(typed) && typed >= info.minAmount;
  const amountChanged = validAmount && typed !== info.amount;
  const reached = info.approvedMembers >= info.target;

  const toggle = () => {
    if (info.enabled) {
      if (window.confirm("Switch the membership fee OFF? New applicants will be able to submit without paying.")) {
        save({ enabled: false }, "Membership fee is now off.");
      }
      return;
    }
    if (!validAmount) {
      setError(`Enter the fee amount first (at least ${naira(info.minAmount)}).`);
      return;
    }
    const warning = reached
      ? ""
      : `NOTE: there are only ${info.approvedMembers} approved members. The target is ${info.target}.\n\n`;
    if (
      window.confirm(
        `${warning}Switch the membership fee ON at ${naira(typed)}?\n\nFrom now on, every application not yet submitted (including saved drafts) must be paid for with Paystack before it can be submitted.`,
      )
    ) {
      save({ enabled: true, amount: typed }, `Membership fee is now on at ${naira(typed)}.`);
    }
  };

  return (
    <>
      {error ? <div className="svc-alert error">{error}</div> : null}
      {notice ? <div className="svc-alert ok">{notice}</div> : null}
      {!info.enabled && reached ? (
        <div className="svc-alert warn">
          You have reached {info.target} members. You can now switch on the membership fee.
        </div>
      ) : null}

      <section className="admin-card svc-card">
        <div className="svc-row">
          <div className="svc-main">
            <div className="svc-title">
              <h3>Membership fee (Paystack)</h3>
              <span className={`svc-badge ${info.enabled ? "on" : "off"}`}>
                {info.enabled ? `On: ${naira(info.amount)}` : "Off"}
              </span>
            </div>
            <p className="svc-desc">
              Approved members: <strong>{info.approvedMembers}</strong> of {info.target}.
              Applications received: <strong>{info.applications}</strong>. While this is
              on, new applicants must pay before they can submit.
            </p>
            <p className="svc-desc">
              Fees collected: <strong>{naira(info.collectedTotal)}</strong> from{" "}
              {info.collectedCount} {info.collectedCount === 1 ? "payment" : "payments"}.
              {info.updatedAt
                ? ` Last changed ${when(info.updatedAt)}${info.updatedByName ? ` by ${info.updatedByName}` : ""}.`
                : ""}
            </p>

            <label className="svc-message">
              <span>Fee amount (₦)</span>
              <div className="svc-message-row">
                <input
                  type="number"
                  min={info.minAmount}
                  inputMode="decimal"
                  value={amount}
                  disabled={!canManage || busy}
                  placeholder="Enter the amount"
                  onChange={(e) => setAmount(e.target.value)}
                />
                {canManage && info.enabled && amountChanged ? (
                  <button
                    type="button"
                    className="svc-save"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Change the membership fee to ${naira(typed)}?`)) {
                        save({ amount: typed }, "New amount saved.");
                      }
                    }}
                  >
                    Save amount
                  </button>
                ) : null}
              </div>
            </label>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={info.enabled}
            aria-label={`Membership fee is ${info.enabled ? "on" : "off"}`}
            className={`svc-switch ${info.enabled ? "on" : "off"}`}
            disabled={!canManage || busy}
            onClick={toggle}
          >
            <span className="svc-knob" />
          </button>
        </div>
      </section>

      {info.refunds.length > 0 ? (
        <section className="admin-card">
          <div className="admin-card-header">
            <h3>Fee payments to check or refund</h3>
          </div>
          <p className="svc-desc">
            Refund in your Paystack dashboard first, then mark it here. Mark it
            straight away: if you allow a rejected applicant to apply again, a
            payment not yet marked as refunded counts for them again.
          </p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Paid</th>
                  <th>Applicant</th>
                  <th>Amount</th>
                  <th>Reason</th>
                  <th>Reference</th>
                  {canManage ? <th>Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {info.refunds.map((r) => (
                  <tr key={r.reference}>
                    <td>{when(r.paidAt)}</td>
                    <td>
                      {r.user?.fullName || "Deleted account"}
                      <br />
                      <span className="muted">{r.user?.email}</span>
                    </td>
                    <td>{naira(r.amountPaid)}</td>
                    <td>{r.note}</td>
                    <td>{r.reference}</td>
                    {canManage ? (
                      <td>
                        <button
                          type="button"
                          className="svc-save"
                          disabled={busy}
                          onClick={() => markRefunded(r)}
                        >
                          Mark as refunded
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}

export default MembershipFeePanel;
