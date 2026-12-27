import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import request from "../utils/api";

const naira = (value) => `₦${Number(value || 0).toLocaleString()}`;

/**
 * "Apply for a loan" section of the member Loans page. It checks the member's
 * eligibility and then shows the right next step: the full loan application
 * first, then the loan application itself.
 */
function LoanApplyPanel() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [eligibility, setEligibility] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user?._id) return;
    try {
      setLoading(true);
      setError("");
      setEligibility(await request("/loans/eligibility", { token: user.token }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [user?._id, user?.token]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return <div className="loan-notice">Checking your eligibility...</div>;
  }

  if (error) {
    return (
      <div className="apply-panel">
        <div className="apply-note warning">
          <strong>We could not check your eligibility.</strong>
          <p>{error}</p>
          <button type="button" className="apply-btn" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!eligibility) return null;

  const multiplier = Number(eligibility.loanMultiplier || 2);
  const application = eligibility.eligibilityApplication;

  let note;
  if (eligibility.hasActiveLoan) {
    note = (
      <div className="apply-note warning">
        <strong>You have an active loan.</strong>
        <p>Please complete your current loan before applying for another one.</p>
      </div>
    );
  } else if (eligibility.hasPendingApplication) {
    note = (
      <div className="apply-note pending">
        <strong>Loan application under review.</strong>
        <p>
          You already have a pending loan application. Please wait for the
          cooperative administrator to review it.
        </p>
      </div>
    );
  } else if (!eligibility.isLoanEligible) {
    if (application?.status === "pending") {
      note = (
        <div className="apply-note pending">
          <strong>Full loan application under review.</strong>
          <p>
            Your full loan application is awaiting review by the cooperative
            administrator. You'll be able to apply for a loan once it's
            approved.
          </p>
        </div>
      );
    } else if (application?.status === "rejected") {
      note = (
        <div className="apply-note warning">
          <strong>Full loan application not approved.</strong>
          <p>
            {application.rejectionReason ||
              "Your last full loan application was not approved."}
          </p>
          <button
            type="button"
            className="apply-btn"
            onClick={() => navigate("/loans/apply-full")}
          >
            Resubmit Full Loan Application
          </button>
        </div>
      );
    } else {
      note = (
        <div className="apply-note eligible">
          <strong>Start your full loan application.</strong>
          <p>
            Before you can apply for a loan, submit a full loan application
            (your BVN and details from your membership record) for admin
            review.
          </p>
          <button
            type="button"
            className="apply-btn"
            onClick={() => navigate("/loans/apply-full")}
          >
            Full Loan Application
          </button>
        </div>
      );
    }
  } else if (eligibility.canApply) {
    note = (
      <div className="apply-note eligible">
        <strong>You are eligible to apply.</strong>
        <p>You can request up to {naira(eligibility.eligibleAmount)}.</p>
        <button
          type="button"
          className="apply-btn"
          onClick={() => navigate("/loans/apply")}
        >
          Apply for Loan
        </button>
      </div>
    );
  } else {
    note = (
      <div className="apply-note warning">
        <strong>You are not currently eligible.</strong>
        <p>
          Your full loan application has been approved, but you need savings
          with the cooperative to determine your loan amount (up to {multiplier}x
          your savings balance).
        </p>
      </div>
    );
  }

  return (
    <div className="apply-panel">
      <p className="apply-rule">
        You can borrow up to <strong>{multiplier}x</strong> your total savings
        with the cooperative.
      </p>

      <div className="apply-figures">
        <div>
          <span>Your Savings</span>
          <strong>{naira(eligibility.savingsBalance)}</strong>
        </div>
        <div>
          <span>Maximum Loan</span>
          <strong>{naira(eligibility.eligibleAmount)}</strong>
        </div>
      </div>

      {note}
    </div>
  );
}

export default LoanApplyPanel;
