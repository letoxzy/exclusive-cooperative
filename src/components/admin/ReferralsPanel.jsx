import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../utils/adminAccess";
import request from "../../utils/api";
import { naira, when } from "./adminFormat";
import "../../styles/admin-tools.css";
import "../../styles/admin-referrals.css";

const STATE_LABEL = {
  "waiting-approval": "Waiting for approval",
  "waiting-contribution": "Waiting for first contribution",
  qualified: "Qualified, no reward yet",
  rewarded: "Rewarded",
  "not-applicable": "No reward due",
};

function rewardLine(r) {
  if (!r) return "";
  if (r.type === "interest-free-loan" && !r.amount) return r.note || "Next loan interest-free";
  return `${naira(r.amount)} to savings`;
}

function ReferralsPanel({ token }) {
  const { user } = useAuth();
  const canManage = hasPermission(user, "referrals.manage");
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState({ enabled: false, rewardType: "savings", savingsAmount: "" });
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const s = await request("/admin/referrals/settings", { token });
      setSettings(s);
      setForm({ enabled: s.enabled, rewardType: s.rewardType, savingsAmount: s.savingsAmount ? String(s.savingsAmount) : "" });
    } catch (err) {
      setError(err.message || "Could not load the referral settings.");
    }
  }, [token]);

  const loadList = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (status) params.set("status", status);
      if (q.trim()) params.set("q", q.trim());
      setData(await request(`/admin/referrals?${params}`, { token }));
    } catch (err) {
      setError(err.message || "Could not load the referrals.");
    }
  }, [token, status, q, page]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const t = setTimeout(loadList, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [loadList, q]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const s = await request("/admin/referrals/settings", {
        method: "PUT",
        token,
        body: { enabled: form.enabled, rewardType: form.rewardType, savingsAmount: Number(form.savingsAmount || 0) },
      });
      setSettings(s);
      setNotice(s.enabled ? "Saved. Referral rewards are on." : "Saved. Referral rewards are off.");
      loadList();
    } catch (err) {
      setError(err.message || "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const recheck = async (row) => {
    setError("");
    setNotice("");
    try {
      const { result } = await request(`/admin/referrals/${row.id}/check`, { method: "POST", token });
      setNotice(result?.status === "granted" ? `Reward given for ${row.friend.name}.` : "Checked: this referral does not qualify yet.");
      loadList();
    } catch (err) {
      setError(err.message || "Could not check this referral.");
    }
  };

  const totals = data?.totals;
  return (
    <>
      <div className="admin-page-heading">
        <div>
          <p className="eyebrow">Members</p>
          <h1>Referrals</h1>
          <p className="admin-subtitle">
            Members share a code. When their friend is approved as a member and makes a first contribution, the
            member gets the reward you set below, once per friend.
          </p>
        </div>
      </div>

      {error ? <div className="svc-alert error" role="alert">{error}</div> : null}
      {notice ? <div className="svc-alert ok" role="status">{notice}</div> : null}

      <form className="rf-settings" onSubmit={save}>
        <h3>Reward</h3>
        <label className="rf-switch">
          <input
            type="checkbox"
            checked={form.enabled}
            disabled={!canManage}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
          />
          <span>Referral rewards are {form.enabled ? "ON" : "OFF"}</span>
        </label>

        <div className="rf-types" role="radiogroup" aria-label="Reward type">
          <label className={`rf-type ${form.rewardType === "savings" ? "on" : ""}`}>
            <input
              type="radio"
              name="rewardType"
              checked={form.rewardType === "savings"}
              disabled={!canManage}
              onChange={() => setForm({ ...form, rewardType: "savings" })}
            />
            <strong>Add money to savings</strong>
            <span>A fixed amount is added to the member's savings.</span>
          </label>
          <label className={`rf-type ${form.rewardType === "interest-free-loan" ? "on" : ""}`}>
            <input
              type="radio"
              name="rewardType"
              checked={form.rewardType === "interest-free-loan"}
              disabled={!canManage}
              onChange={() => setForm({ ...form, rewardType: "interest-free-loan" })}
            />
            <strong>Next loan interest-free</strong>
            <span>The member's next loan has no interest (only for members who normally pay interest).</span>
          </label>
        </div>

        <label className="rf-amount">
          {form.rewardType === "savings" ? "Amount to add to savings (₦)" : "Savings amount for members who already pay no interest (₦, optional)"}
          <input
            type="number"
            min="0"
            max="10000000"
            inputMode="numeric"
            placeholder="e.g. 500"
            value={form.savingsAmount}
            disabled={!canManage}
            onChange={(e) => setForm({ ...form, savingsAmount: e.target.value })}
          />
        </label>

        {canManage ? (
          <button type="submit" className="tl-btn" disabled={busy}>
            {busy ? "Saving…" : "Save reward"}
          </button>
        ) : (
          <p className="tl-muted">You can view this page. Only a supervisor can change the reward.</p>
        )}
        {settings?.updatedByName ? (
          <p className="tl-muted">Last changed by {settings.updatedByName}{settings.updatedAt ? ` on ${when(settings.updatedAt)}` : ""}.</p>
        ) : null}
      </form>

      {totals ? (
        <div className="tl-cards">
          <div className="tl-card"><small>Referrals</small><strong>{totals.referrals}</strong><span>friends who used a code</span></div>
          <div className="tl-card"><small>Rewarded</small><strong>{totals.rewarded}</strong><span>{naira(totals.paidOut)} added to savings</span></div>
          <div className="tl-card"><small>Waiting</small><strong>{totals.waiting}</strong><span>not yet approved or no contribution</span></div>
          {totals.qualified ? (
            <div className="tl-card warn"><small>Qualified, unpaid</small><strong>{totals.qualified}</strong><span>earned while rewards were off</span></div>
          ) : null}
        </div>
      ) : null}

      <div className="tl-bar">
        <label>
          Status
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {Object.entries(STATE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Search
          <input type="search" placeholder="Name, email or code" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </label>
      </div>

      <div className="tl-table-wrap">
        <table className="tl-table">
          <thead>
            <tr>
              <th>Referred by</th>
              <th>Friend</th>
              <th>Joined</th>
              <th>Status</th>
              <th>Reward</th>
              {canManage ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={canManage ? 6 : 5}>Loading…</td></tr>
            ) : data.rows.length === 0 ? (
              <tr><td colSpan={canManage ? 6 : 5}>No referrals match.</td></tr>
            ) : (
              data.rows.map((row) => (
                <tr key={row.id}>
                  <td className="tl-who"><strong>{row.referrer.name}</strong><span>{row.referrer.code}</span></td>
                  <td className="tl-who"><strong>{row.friend.name}</strong><span>{row.friend.email}</span></td>
                  <td>{when(row.joinedAt)}</td>
                  <td><span className={`rf-state ${row.state}`}>{STATE_LABEL[row.state]}</span></td>
                  <td>{rewardLine(row.reward) || "—"}</td>
                  {canManage ? (
                    <td>
                      {row.state === "qualified" ? (
                        <button type="button" className="tl-btn small ghost" onClick={() => recheck(row)}>Check again</button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.pages > 1 ? (
        <div className="tl-bar" style={{ marginTop: 12 }}>
          <button type="button" className="tl-btn ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="tl-muted">Page {data.page} of {data.pages}</span>
          <button type="button" className="tl-btn ghost small" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      ) : null}
    </>
  );
}

export default ReferralsPanel;
