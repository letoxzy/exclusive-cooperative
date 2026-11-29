import { useEffect, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import request from "../utils/api";
import "../styles/dashboard.css";

// Paystack returns the applicant here after paying the membership fee.
function MembershipPaymentCallback() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [status, setStatus] = useState("checking");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  const reference = searchParams.get("reference") || searchParams.get("trxref");
  const userId = user?._id;
  const token = user?.token;

  useEffect(() => {
    if (!reference || !userId) {
      setStatus("error");
      setMessage("Missing payment reference.");
      return;
    }

    setStatus("checking");
    setMessage("");
    request(
      `/payments/paystack/membership-fee/verify/${encodeURIComponent(reference)}`,
      { token },
    )
      .then((data) => {
        setStatus("success");
        setMessage(
          `Your membership fee of ₦${Number(data.amount || 0).toLocaleString()} has been received. One more step: submit your application.`,
        );
      })
      .catch((err) => {
        setStatus("error");
        setMessage(
          `${err.message} If you were charged, do not pay again. Check again in a few minutes or contact the cooperative office. Reference: ${reference}`,
        );
      });
  }, [reference, userId, token, attempt]);

  return (
    <div className="dashboard-page">
      <div className="payment-status-card">
        <span className={`payment-status-mark ${status}`}>
          {status === "success" ? "✓" : status === "error" ? "✕" : "…"}
        </span>
        <h2>
          {status === "checking" && "Confirming your payment..."}
          {status === "success" && "Payment confirmed"}
          {status === "error" && "Payment could not be confirmed"}
        </h2>
        <p>{message}</p>
        {status === "error" && reference && (
          <p>
            <button type="button" className="banner-link" onClick={() => setAttempt((n) => n + 1)}>
              Check again
            </button>
          </p>
        )}
        {status !== "checking" && (
          <Link to="/membership" className="banner-link">
            {status === "success" ? "Continue and submit my application →" : "Back to my application →"}
          </Link>
        )}
      </div>
    </div>
  );
}

export default MembershipPaymentCallback;
