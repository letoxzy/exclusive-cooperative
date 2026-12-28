import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useT } from "../context/LanguageContext";
import request from "../utils/api";

// The same terms the server uses when a loan is approved.
const TERMS = [
  { months: 3, rate: 5 },
  { months: 6, rate: 7 },
  { months: 12, rate: 10 },
];

const naira = (value) => `₦${Math.round(Number(value) || 0).toLocaleString("en-NG")}`;

/** Shows what a loan would cost for each repayment period. */
function LoanCalculator() {
  const { user } = useAuth();
  const { t } = useT();
  const [amountText, setAmountText] = useState("");
  const [months, setMonths] = useState(3);
  const [interestFree, setInterestFree] = useState(false);

  // Members on an interest-free package (or with a referral reward) pay no interest.
  useEffect(() => {
    let alive = true;
    request("/loans/eligibility", { token: user?.token })
      .then((data) => {
        if (alive) {
          setInterestFree(
            data?.membershipType === "interest-free" || Boolean(data?.interestWaiver),
          );
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user?.token]);

  const principal = Number(amountText.replace(/[^\d]/g, "")) || 0;
  const term = TERMS.find((item) => item.months === months) || TERMS[0];
  const rate = interestFree ? 0 : term.rate;
  const interest = Math.round((principal * rate) / 100);
  const total = principal + interest;
  const perMonth = total / months;

  return (
    <section className="extra-card calc-card">
      <h3 className="calc-title">{t("calc.title")}</h3>
      <p className="extra-text">{t("calc.sub")}</p>

      <label className="calc-field">
        <span>{t("calc.amount")}</span>
        <input
          inputMode="numeric"
          value={amountText}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "").slice(0, 10);
            setAmountText(digits ? Number(digits).toLocaleString("en-NG") : "");
          }}
          placeholder="100,000"
        />
      </label>

      <div className="calc-field">
        <span>{t("calc.term")}</span>
        <div className="calc-terms" role="group" aria-label={t("calc.term")}>
          {TERMS.map((item) => (
            <button
              type="button"
              key={item.months}
              className={`calc-term ${item.months === months ? "on" : ""}`}
              aria-pressed={item.months === months}
              onClick={() => setMonths(item.months)}
            >
              <strong>{t("calc.months", { n: item.months })}</strong>
              <small>{interestFree ? "0%" : `${item.rate}%`}</small>
            </button>
          ))}
        </div>
      </div>

      {interestFree && <p className="calc-free">{t("calc.interest_free")}</p>}

      <div className="calc-result" aria-live="polite">
        <div>
          <span>{t("calc.total")}</span>
          <strong>{naira(total)}</strong>
        </div>
        <div>
          <span>{t("calc.interest", { rate })}</span>
          <strong>{naira(interest)}</strong>
        </div>
        <div>
          <span>{t("calc.per_month")}</span>
          <strong>{naira(perMonth)}</strong>
        </div>
      </div>

      <p className="extra-note">{t("calc.note")}</p>
    </section>
  );
}

export default LoanCalculator;
