import { useCallback, useEffect, useState } from "react";
import request from "../../utils/api";
import { naira } from "./adminFormat";
import "../../styles/admin-tools.css";

const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
const shiftKey = (key, days) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

function DailySummaryPanel({ token }) {
  const [date, setDate] = useState(todayKey());
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setS(null);
    try {
      const d = await request(`/admin/tools/summary?date=${date}`, { token });
      setS(d.summary);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load the summary.");
    }
  }, [token, date]);

  useEffect(() => {
    load();
  }, [load]);

  const emailIt = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await request("/admin/tools/summary/email", { method: "POST", token, body: {} });
      setNotice(`Today's summary was emailed to ${r.sent} address${r.sent === 1 ? "" : "es"}.`);
    } catch (err) {
      setError(err.message || "The email could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  const today = todayKey();
  return (
    <>
      <div className="admin-page-heading">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Daily Summary</h1>
          <p className="admin-subtitle">What happened on one day, in one place (Lagos time).</p>
        </div>
      </div>

      {error ? <div className="svc-alert error" role="alert">{error}</div> : null}
      {notice ? <div className="svc-alert ok" role="status">{notice}</div> : null}

      <div className="tl-bar">
        <button type="button" className="tl-btn ghost" onClick={() => setDate(shiftKey(date, -1))} aria-label="Previous day">←</button>
        <label>Day<input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <button type="button" className="tl-btn ghost" onClick={() => setDate(shiftKey(date, 1))} disabled={date >= today} aria-label="Next day">→</button>
        {date !== today ? <button type="button" className="tl-btn ghost" onClick={() => setDate(today)}>Today</button> : null}
        <button type="button" className="tl-btn" onClick={emailIt} disabled={busy}>{busy ? "Sending…" : "Email today's summary"}</button>
      </div>

      {s ? (
        <>
          <div className="tl-cards">
            <div className="tl-card"><small>Contributions</small><strong>{naira(s.contributions.total)}</strong><span>{s.contributions.count} payment{s.contributions.count === 1 ? "" : "s"}</span></div>
            <div className="tl-card"><small>Withdrawals paid</small><strong>{naira(s.withdrawals.paidTotal)}</strong><span>{s.withdrawals.paidCount} of {s.withdrawals.count} requested</span></div>
            <div className="tl-card"><small>Loan repayments</small><strong>{naira(s.repayments.total)}</strong><span>{s.repayments.count} payment{s.repayments.count === 1 ? "" : "s"}</span></div>
            <div className="tl-card"><small>New members</small><strong>{s.members.joined}</strong></div>
          </div>
          <ul className="tl-list">
            <li><span>Loans applied for</span><span>{s.loans.applied} ({naira(s.loans.appliedTotal)})</span></li>
            <li><span>Loans approved</span><span>{s.loans.approved}</span></li>
            <li><span>Loans paid out</span><span>{s.loans.disbursed} ({naira(s.loans.disbursedTotal)})</span></li>
            <li><span>Withdrawals still processing</span><span>{s.withdrawals.processing}</span></li>
            <li><span>Withdrawals failed or rejected</span><span>{s.withdrawals.failed}</span></li>
            <li><span>Overdue loans right now</span><span>{s.overdue.count} ({naira(s.overdue.outstanding)})</span></li>
            <li><span>Chats waiting for a reply right now</span><span>{s.chat.waiting}</span></li>
          </ul>
          <p className="svc-footnote">Overdue loans and waiting chats are live counts, so they do not change with the day you pick. To get this by email every evening, set DAILY_SUMMARY_ENABLED=true on the server.</p>
        </>
      ) : !error ? <p className="svc-empty">Loading…</p> : null}
    </>
  );
}

export default DailySummaryPanel;
