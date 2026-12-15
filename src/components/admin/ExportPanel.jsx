import { useState } from "react";
import { API_URL } from "../../utils/api";
import "../../styles/admin-tools.css";

const KINDS = [
  ["contributions", "Contributions"],
  ["withdrawals", "Withdrawals"],
  ["loans", "Loans"],
  ["repayments", "Loan repayments"],
  ["members", "Members"],
];

const lagosKey = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(d);
const daysAgo = (n) => lagosKey(new Date(Date.now() - n * 86400000));
const monthStart = () => `${lagosKey().slice(0, 7)}-01`;

function ExportPanel({ token }) {
  const [kind, setKind] = useState("contributions");
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(lagosKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const download = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const headers = token && token !== "cookie" ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_URL}/admin/tools/export/${kind}?from=${from}&to=${to}`, {
        headers,
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "The export could not be created.");
      }
      const rows = res.headers.get("X-Row-Count");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${kind}-${from}-to-${to}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setNotice(
        rows === null
          ? "Download started. Open the file in Excel."
          : `Downloaded ${rows} row${rows === "1" ? "" : "s"}. Open the file in Excel.`,
      );
    } catch (err) {
      setError(err.message === "Failed to fetch" ? "No network. Check your internet connection." : err.message);
    } finally {
      setBusy(false);
    }
  };

  const preset = (a, b) => {
    setFrom(a);
    setTo(b);
  };

  return (
    <>
      <div className="admin-page-heading">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Export Data</h1>
          <p className="admin-subtitle">Download records for a period as a file that opens in Excel.</p>
        </div>
      </div>

      {error ? <div className="svc-alert error" role="alert">{error}</div> : null}
      {notice ? <div className="svc-alert ok" role="status">{notice}</div> : null}

      <div className="tl-kinds" role="radiogroup" aria-label="What to export">
        {KINDS.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={kind === id} className={`tl-kind ${kind === id ? "on" : ""}`} onClick={() => setKind(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="tl-bar">
        <label>From<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} min={from} max={lagosKey()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <button type="button" className="tl-btn" onClick={download} disabled={busy || !from || !to}>{busy ? "Preparing…" : "Download for Excel"}</button>
      </div>
      <div className="tl-presets">
        <button type="button" className="tl-btn ghost small" onClick={() => preset(lagosKey(), lagosKey())}>Today</button>
        <button type="button" className="tl-btn ghost small" onClick={() => preset(daysAgo(6), lagosKey())}>Last 7 days</button>
        <button type="button" className="tl-btn ghost small" onClick={() => preset(monthStart(), lagosKey())}>This month</button>
        <button type="button" className="tl-btn ghost small" onClick={() => preset(daysAgo(29), lagosKey())}>Last 30 days</button>
      </div>
      <p className="svc-footnote">
        The file is a CSV, which Excel opens directly. A period can be up to one year. Members are listed by the date they joined; the others by the date of the record.
      </p>
    </>
  );
}

export default ExportPanel;
