import { useCallback, useEffect, useState } from "react";
import { FaPlus, FaTrashAlt } from "react-icons/fa";
import { useAuth } from "../context/AuthContext";
import { useT } from "../context/LanguageContext";
import request from "../utils/api";
import "../styles/member-extras.css";

const naira = (value) => `₦${Math.round(Number(value) || 0).toLocaleString("en-NG")}`;

/** Savings goals: a target amount with a progress bar for each. */
function Goals() {
  const { user } = useAuth();
  const { t } = useT();
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", target: "", targetDate: "" });

  const load = useCallback(async () => {
    try {
      const data = await request("/goals", { token: user?.token });
      setGoals(Array.isArray(data?.goals) ? data.goals : []);
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [user?.token]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (key) => (event) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await request("/goals", {
        method: "POST",
        token: user?.token,
        body: {
          name: form.name,
          target: Number(String(form.target).replace(/[^\d.]/g, "")),
          targetDate: form.targetDate || undefined,
        },
      });
      setForm({ name: "", target: "", targetDate: "" });
      setAdding(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (goal) => {
    if (!window.confirm(t("goal.delete_confirm"))) return;
    try {
      await request(`/goals/${goal.id}`, { method: "DELETE", token: user?.token });
      setGoals((prev) => prev.filter((g) => g.id !== goal.id));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="extra-page">
      <header className="extra-head with-action">
        <div>
          <h2>{t("goal.title")}</h2>
          <p>{t("goal.sub")}</p>
        </div>
        {!adding && (
          <button type="button" className="extra-btn" onClick={() => setAdding(true)}>
            <FaPlus /> {t("goal.new")}
          </button>
        )}
      </header>

      {error && <div className="extra-error">{error}</div>}

      {adding && (
        <form className="extra-card extra-form" onSubmit={submit}>
          <label>
            <span>{t("goal.name")}</span>
            <input
              required
              minLength={2}
              maxLength={40}
              value={form.name}
              onChange={update("name")}
              placeholder={t("goal.name_ph")}
            />
          </label>
          <label>
            <span>{t("goal.target")}</span>
            <input
              required
              inputMode="numeric"
              value={form.target}
              onChange={update("target")}
              placeholder="100000"
            />
          </label>
          <label>
            <span>{t("goal.date")}</span>
            <input type="date" value={form.targetDate} onChange={update("targetDate")} />
          </label>
          <div className="extra-actions">
            <button type="submit" className="extra-btn" disabled={saving}>
              {t("goal.save")}
            </button>
            <button
              type="button"
              className="extra-btn ghost"
              onClick={() => setAdding(false)}
            >
              {t("goal.cancel")}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="extra-card">...</div>
      ) : goals.length === 0 && !adding ? (
        <div className="extra-card extra-empty">{t("goal.none")}</div>
      ) : (
        <div className="goal-list">
          {goals.map((goal) => (
            <article className={`extra-card goal ${goal.achieved ? "done" : ""}`} key={goal.id}>
              <div className="goal-top">
                <strong>{goal.name}</strong>
                <button
                  type="button"
                  className="goal-delete"
                  onClick={() => remove(goal)}
                  aria-label={`${t("goal.delete")}: ${goal.name}`}
                  title={t("goal.delete")}
                >
                  <FaTrashAlt />
                </button>
              </div>
              <div className="goal-bar" role="progressbar" aria-valuenow={goal.percent} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${goal.percent}%` }} />
              </div>
              <div className="goal-meta">
                <span>
                  {t("goal.saved_of", { saved: naira(goal.saved), target: naira(goal.target) })}
                </span>
                <b>{goal.achieved ? t("goal.achieved") : `${goal.percent}%`}</b>
              </div>
              {goal.targetDate && (
                <small className="goal-date">
                  {t("goal.by", {
                    date: new Date(goal.targetDate).toLocaleDateString("en-NG", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }),
                  })}
                </small>
              )}
            </article>
          ))}
        </div>
      )}

      <p className="extra-note">{t("goal.progress_note")}</p>
    </div>
  );
}

export default Goals;
