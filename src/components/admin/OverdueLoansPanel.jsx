import { useCallback, useEffect, useState } from "react";
import request from "../../utils/api";
import { naira, when } from "./adminFormat";
import "../../styles/admin-tools.css";

function RemindModal({ loan, channel, busy, onSend, onClose }) {
  const [message, setMessage] = useState(loan.suggestedMessage);
  return (
    <div className="tl-modal-back" role="dialog" aria-modal="true" aria-label="Send reminder" onClick={onClose}>
      <div className="tl-modal" onClick={(e) => e.stopPropagation()}>
        <h3>{channel === "sms" ? "Send an SMS" : "Send a push reminder"} to {loan.member.fullName}</h3>
        <textarea rows={5} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} />
        <span className="tl-muted">{message.length}/300 · {channel === "sms" ? loan.member.phone : "Appears in the member's app inbox and as a phone alert"}</span>
        <div className="row">
          <button type="button" className="tl-btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="tl-btn" disabled={busy || !message.trim()} onClick={() => onSend(message.trim())}>
            {busy ? "Sending…" : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}

function OverdueLoansPanel({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState(null); // { loan, channel }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await request("/admin/overdue", { token }));
      setError("");
    } catch (err) {
      setError(err.message || "Could not load the overdue loans.");
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (message) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`/admin/overdue/${modal.loan.loanId}/remind`, {
        method: "POST",
        token,
        body: { channel: modal.channel, message },
      });
      setNotice(`Reminder sent to ${modal.loan.member.fullName}.`);
      setModal(null);
      load();
    } catch (err) {
      setError(err.message || "The reminder could not be sent.");
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  const remindAll = async () => {
    const n = data?.totals?.remindable || 0;
    if (!n || !window.confirm(`Send a push reminder to ${n} member${n === 1 ? "" : "s"} who have not been reminded today?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await request("/admin/overdue/remind-all", { method: "POST", token, body: {} });
      setNotice(`Sent ${r.sent} reminder${r.sent === 1 ? "" : "s"}${r.failed ? `, ${r.failed} failed` : ""}.`);
      load();
    } catch (err) {
      setError(err.message || "The reminders could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  const t = data?.totals;
  return (
    <>
      <div className="admin-page-heading">
        <div>
          <p className="eyebrow">Loans</p>
          <h1>Overdue Loans</h1>
          <p className="admin-subtitle">Loans past their final due date. Remind members from here; each loan can be reminded once a day.</p>
        </div>
        <button type="button" className="tl-btn" onClick={remindAll} disabled={busy || !t?.remindable}>
          Remind all ({t?.remindable || 0})
        </button>
      </div>

      {error ? <div className="svc-alert error" role="alert">{error}</div> : null}
      {notice ? <div className="svc-alert ok" role="status">{notice}</div> : null}

      <div className="tl-cards">
        <div className="tl-card warn"><small>Overdue loans</small><strong>{t ? t.count : "…"}</strong></div>
        <div className="tl-card warn"><small>Total owing</small><strong>{t ? naira(t.outstanding) : "…"}</strong></div>
        <div className="tl-card"><small>Over 30 days late</small><strong>{t ? t.severe : "…"}</strong></div>
        <div className="tl-card"><small>Can be reminded now</small><strong>{t ? t.remindable : "…"}</strong></div>
      </div>

      <div className="tl-table-wrap">
        <table className="tl-table">
          <thead>
            <tr><th>Member</th><th>Owing</th><th>Late</th><th>Was due</th><th>Last reminder</th><th>Remind</th></tr>
          </thead>
          <tbody>
            {(data?.loans || []).map((l) => (
              <tr key={l.loanId}>
                <td className="tl-who"><strong>{l.member.fullName}</strong><span>{l.member.phone || l.member.email}</span></td>
                <td><strong>{naira(l.outstandingBalance)}</strong><div className="tl-muted">of {naira(l.amount)} loan</div></td>
                <td><span className={`tl-late ${l.daysLate > 30 ? "severe" : ""}`}>{l.daysLate} day{l.daysLate === 1 ? "" : "s"}</span></td>
                <td>{when(l.finalDueDate)}</td>
                <td>{l.lastFollowUpAt ? <>{when(l.lastFollowUpAt)}<div className="tl-muted">{l.lastFollowUpChannel === "sms" ? "SMS" : "Push"} · {l.followUps} sent</div></> : <span className="tl-muted">Never</span>}</td>
                <td>
                  <div className="tl-actions">
                    <button type="button" className="tl-btn small" disabled={!l.remindable} onClick={() => setModal({ loan: l, channel: "push" })}>Push</button>
                    <button type="button" className="tl-btn ghost small" disabled={!l.remindable || !l.member.phone} onClick={() => setModal({ loan: l, channel: "sms" })}>SMS</button>
                  </div>
                  {!l.remindable ? <div className="tl-muted">Reminded today</div> : null}
                </td>
              </tr>
            ))}
            {data && data.loans.length === 0 ? <tr><td colSpan={6} className="svc-empty">No overdue loans. 🎉</td></tr> : null}
            {!data && !error ? <tr><td colSpan={6} className="svc-empty">Loading…</td></tr> : null}
          </tbody>
        </table>
      </div>

      {modal ? <RemindModal loan={modal.loan} channel={modal.channel} busy={busy} onSend={send} onClose={() => setModal(null)} /> : null}
    </>
  );
}

export default OverdueLoansPanel;
