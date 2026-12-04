import { useEffect } from "react";
import "../../styles/member-panel.css";

const fmtDate = (v) => (v ? new Date(v).toLocaleString() : "—");
const naira = (v) => `₦${Number(v || 0).toLocaleString()}`;
const cap = (v) => (v ? String(v).charAt(0).toUpperCase() + String(v).slice(1) : "—");

// [label, getter] — only rows with a value are shown.
const EXTRA = {
  Savings: (r) => [
    ["Payment method", cap(r.method)],
    ["Note", r.note],
    ["Reviewed by", r.reviewedBy?.fullName || r.reviewedBy?.email],
    ["Reviewed on", r.reviewedAt && fmtDate(r.reviewedAt)],
    ["Rejection reason", r.rejectionReason],
  ],
  "Loan Repayment": (r) => [
    ["Payment method", cap(r.method)],
    ["Note", r.note],
    ["Receipt", r.receiptUrl, "link"],
    ["Reviewed on", r.reviewedAt && fmtDate(r.reviewedAt)],
    ["Rejection reason", r.rejectionReason],
  ],
  "Loan Disbursement": (r) => [
    ["Loan type", cap(r.loanType)],
    ["Interest rate", r.interestRate != null && `${r.interestRate}%`],
    ["Outstanding balance", r.outstandingBalance != null && naira(r.outstandingBalance)],
    ["Applied on", r.applicationDate && fmtDate(r.applicationDate)],
    ["Disbursed on", r.disbursedDate && fmtDate(r.disbursedDate)],
    ["Purpose", r.purpose],
  ],
};

export default function TransactionPanel({ transaction, onClose, onOpenMember }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const t = transaction;
  const raw = t.raw || {};
  const money = t.direction === "Money In";
  const extra = (EXTRA[t.type]?.(raw) || []).filter(([, v]) => v);

  return (
    <>
      <div className="mp-backdrop" onClick={onClose} />
      <aside className="mp-panel" role="dialog" aria-label="Transaction details">
        <header className="mp-head">
          <div className="mp-title">
            <p style={{ margin: 0 }}>{t.type}</p>
            <h3 style={{ fontSize: 26 }}>
              {money ? "+" : "−"}{naira(t.amount)}
            </h3>
            <div className="mp-badges">
              <span className="mp-badge">{t.direction}</span>
              <span className={`status-badge ${t.status}`}>{t.status}</span>
            </div>
          </div>
          <button type="button" className="mp-x" onClick={onClose} aria-label="Close">×</button>
        </header>

        <div className="mp-body">
          <section className="mp-section">
            <h4>Transaction</h4>
            <div className="mp-grid">
              <Row label="Date" value={fmtDate(t.date)} />
              <Row label="Type" value={t.type} />
              <Row label="Direction" value={t.direction} />
              <Row label="Status" value={cap(t.status)} />
              <div className="mp-field wide">
                <label>Reference</label>
                <div className="mp-value" style={{ fontFamily: "monospace" }}>{t.reference}</div>
              </div>
              {extra.map(([label, value, kind]) => (
                <div key={label} className="mp-field wide">
                  <label>{label}</label>
                  <div className="mp-value">
                    {kind === "link" ? <a href={value} target="_blank" rel="noreferrer">Open receipt</a> : value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="mp-section">
            <h4>Member</h4>
            <div className="mp-grid">
              <Row label="Name" value={t.member} />
              <Row label="Email" value={raw.user?.email || "—"} />
            </div>
          </section>
        </div>

        {onOpenMember && (
          <footer className="mp-foot">
            <button type="button" className="mp-btn primary" onClick={onOpenMember}>Open member</button>
          </footer>
        )}
      </aside>
    </>
  );
}

function Row({ label, value }) {
  return <div className="mp-field"><label>{label}</label><div className="mp-value">{value}</div></div>;
}
