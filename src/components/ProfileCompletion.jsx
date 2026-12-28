import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useT } from "../context/LanguageContext";

/**
 * A short checklist on the dashboard. Hidden once everything is done.
 * It uses only what the login already tells us about the member.
 */
function ProfileCompletion() {
  const { user } = useAuth();
  const { t } = useT();
  if (!user) return null;

  const steps = [
    { key: "comp.photo", done: Boolean(user.avatarUrl), to: "/profile" },
    { key: "comp.member", done: Boolean(user.isApprovedMember), to: "/membership" },
    { key: "comp.pin", done: Boolean(user.hasAppPin), to: "/settings" },
    { key: "comp.savings", done: Number(user.savingsBalance) > 0, to: "/dashboard/savings" },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const percent = Math.round((doneCount / steps.length) * 100);

  return (
    <section className="extra-card completion" aria-label={t("comp.title")}>
      <div className="completion-top">
        <strong>{t("comp.title")}</strong>
        <span>{t("comp.percent", { n: percent })}</span>
      </div>
      <div className="goal-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <ul className="completion-list">
        {steps.map((step) => (
          <li key={step.key} className={step.done ? "done" : ""}>
            <span className="completion-check">{step.done ? "✓" : ""}</span>
            <span className="completion-text">{t(step.key)}</span>
            {step.done ? (
              <small>{t("comp.done")}</small>
            ) : (
              <Link to={step.to}>{t("comp.go")}</Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default ProfileCompletion;
