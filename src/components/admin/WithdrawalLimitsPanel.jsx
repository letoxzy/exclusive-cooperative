import { useState, useEffect, useCallback } from "react";
import request from "../../utils/api";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../utils/adminAccess";
import { naira, when } from "./adminFormat";
import "../../styles/admin-services.css";

// Lets the office raise or lower how much members can withdraw.
//  1. the monthly share of this month's contributions (default 40%)
//  2. the daily cap on USSD withdrawals
function WithdrawalLimitsPanel({ token }) {
  const { user } = useAuth();
  const canManage = hasPermission(user, "settings.manage");

  const [info, setInfo] = useState(null);
  const [percent, setPercent] = useState("");
  const [daily, setDaily] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const apply = (data) => {
    setInfo(data);
    setPercent(String(data.percent));
    setDaily(data.ussdDailyLimit ? String(data.ussdDailyLimit) : "");
  };

  const load = useCallback(async () => {
    setError("");
    try {
      apply(await request("/admin/withdrawal-limits", { token }));
    } catch (err) {
      setError(err.message || "Failed to load the withdrawal limits.");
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
      apply(await request("/admin/withdrawal-limits", { method: "PATCH", token, body }));
      setNotice(doneText);
    } catch (err) {
      setError(err.message || "Failed to update the withdrawal limits.");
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

  const typedPercent = Number(percent);
  const validPercent =
    percent !== "" &&
    Number.isFinite(typedPercent) &&
    typedPercent >= info.minPercent &&
    typedPercent <= info.maxPercent;
  const percentChanged = validPercent && typedPercent !== info.percent;

  const typedDaily = Number(daily);
  const validDaily =
    daily !== "" && Number.isFinite(typedDaily) && typedDaily > 0 && typedDaily <= info.maxUssdDailyLimit;
  const dailyChanged = validDaily && typedDaily !== info.ussdDailyLimit;

  const dailyBadge =
    info.ussdDailyLimit === null
      ? "Server default"
      : info.ussdDailyLimit === 0
        ? "No cap"
        : naira(info.ussdDailyLimit);

  const savePercent = () => {
    const direction = typedPercent > info.percent ? "raise" : "lower";
    if (
      window.confirm(
        `${direction[0].toUpperCase()}${direction.slice(1)} the monthly withdrawal limit from ${info.percent}% to ${typedPercent}%?\n\nThis applies to ALL members straight away, including money they already contributed this month. Contributions recorded earlier keep the split they were saved with.`,
      )
    ) {
      save({ percent: typedPercent }, `Monthly withdrawal limit is now ${typedPercent}%.`);
    }
  };

  const saveDaily = () => {
    if (
      window.confirm(
        `Set the USSD daily withdrawal cap to ${naira(typedDaily)} per member?\n\nThis applies to everyone straight away.`,
      )
    ) {
      save({ ussdDailyLimit: typedDaily }, `USSD daily cap is now ${naira(typedDaily)}.`);
    }
  };

  const noCap = () => {
    if (
      window.confirm(
        "Remove the USSD daily cap? Members will only be limited by their monthly withdrawal limit.",
      )
    ) {
      save({ ussdDailyLimit: 0 }, "USSD daily cap removed.");
    }
  };

  const useDefault = () => {
    if (window.confirm("Go back to the server's default USSD daily cap?")) {
      save({ ussdDailyLimit: null }, "USSD daily cap is back to the server default.");
    }
  };

  return (
    <>
      {error ? <div className="svc-alert error">{error}</div> : null}
      {notice ? <div className="svc-alert ok">{notice}</div> : null}

      <section className="admin-card svc-card">
        <div className="svc-row">
          <div className="svc-main">
            <div className="svc-title">
              <h3>Monthly withdrawal limit</h3>
              <span className="svc-badge on">{info.percent}%</span>
            </div>
            <p className="svc-desc">
              Each member can withdraw this share of the contributions they made{" "}
              <strong>this month</strong>, once a month. The default is {info.defaultPercent}%. The
              rest stays locked as savings.
            </p>
            <label className="svc-message">
              <span>
                Percentage ({info.minPercent}–{info.maxPercent})
              </span>
              <div className="svc-message-row">
                <input
                  type="number"
                  min={info.minPercent}
                  max={info.maxPercent}
                  step="0.1"
                  inputMode="decimal"
                  value={percent}
                  disabled={!canManage || busy}
                  onChange={(e) => setPercent(e.target.value)}
                />
                {canManage && percentChanged ? (
                  <button type="button" className="svc-save" disabled={busy} onClick={savePercent}>
                    Save percentage
                  </button>
                ) : null}
                {canManage && info.percent !== info.defaultPercent ? (
                  <button
                    type="button"
                    className="svc-save"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Go back to the default ${info.defaultPercent}% for everyone?`)) {
                        save({ percent: info.defaultPercent }, `Back to ${info.defaultPercent}%.`);
                      }
                    }}
                  >
                    Reset to {info.defaultPercent}%
                  </button>
                ) : null}
              </div>
            </label>
          </div>
        </div>
      </section>

      <section className="admin-card svc-card">
        <div className="svc-row">
          <div className="svc-main">
            <div className="svc-title">
              <h3>USSD daily withdrawal cap</h3>
              <span className={`svc-badge ${info.ussdDailyLimit === 0 ? "off" : "on"}`}>{dailyBadge}</span>
            </div>
            <p className="svc-desc">
              The most a member can withdraw by USSD in one day. It is on top of the monthly limit above.
              {info.ussdDailyLimit === null ? " No value has been set here, so the server's default applies." : ""}
            </p>
            <label className="svc-message">
              <span>Daily cap (₦)</span>
              <div className="svc-message-row">
                <input
                  type="number"
                  min="1"
                  inputMode="decimal"
                  value={daily}
                  disabled={!canManage || busy}
                  placeholder="Enter the amount"
                  onChange={(e) => setDaily(e.target.value)}
                />
                {canManage && dailyChanged ? (
                  <button type="button" className="svc-save" disabled={busy} onClick={saveDaily}>
                    Save cap
                  </button>
                ) : null}
                {canManage && info.ussdDailyLimit !== 0 ? (
                  <button type="button" className="svc-save" disabled={busy} onClick={noCap}>
                    No cap
                  </button>
                ) : null}
                {canManage && info.ussdDailyLimit !== null ? (
                  <button type="button" className="svc-save" disabled={busy} onClick={useDefault}>
                    Use server default
                  </button>
                ) : null}
              </div>
            </label>
            {info.updatedAt ? (
              <p className="svc-desc">
                Last changed {when(info.updatedAt)}
                {info.updatedByName ? ` by ${info.updatedByName}` : ""}.
              </p>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}

export default WithdrawalLimitsPanel;
