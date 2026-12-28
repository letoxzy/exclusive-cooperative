import { useCallback, useEffect, useState } from "react";
import { FaCopy, FaWhatsapp, FaLink } from "react-icons/fa";
import { useAuth } from "../context/AuthContext";
import { useT } from "../context/LanguageContext";
import request from "../utils/api";
import "../styles/member-extras.css";

/** Invite friends: the member's referral code, an invite link and their numbers. */
function Referrals() {
  const { user } = useAuth();
  const { t } = useT();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let alive = true;
    request("/referral", { token: user?.token })
      .then((data) => alive && setInfo(data))
      .catch(() => alive && setError(t("ref.load_error")));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.token]);

  const code = info?.code || "";
  const link = code ? `${window.location.origin}/register?ref=${code}` : "";

  const copy = useCallback(async (text, which) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers: select a temporary box and copy from it.
      const box = document.createElement("textarea");
      box.value = text;
      document.body.appendChild(box);
      box.select();
      document.execCommand("copy");
      box.remove();
    }
    setCopied(which);
    setTimeout(() => setCopied(""), 1800);
  }, []);

  const shareText = t("ref.share_text", { code, link });

  return (
    <div className="extra-page">
      <header className="extra-head">
        <h2>{t("ref.title")}</h2>
        <p>{t("ref.sub")}</p>
      </header>

      {error && <div className="extra-error">{error}</div>}

      {!info && !error && <div className="extra-card">...</div>}

      {info && (
        <>
          <section className="extra-card ref-code-card">
            <span className="extra-label">{t("ref.your_code")}</span>
            <strong className="ref-code" data-testid="ref-code">
              {code}
            </strong>
            <div className="extra-actions">
              <button
                type="button"
                className="extra-btn"
                onClick={() => copy(code, "code")}
              >
                <FaCopy /> {copied === "code" ? t("ref.copied") : t("ref.copy_code")}
              </button>
              <button
                type="button"
                className="extra-btn ghost"
                onClick={() => copy(link, "link")}
              >
                <FaLink /> {copied === "link" ? t("ref.copied") : t("ref.copy_link")}
              </button>
              <a
                className="extra-btn whatsapp"
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <FaWhatsapp /> {t("ref.share_whatsapp")}
              </a>
            </div>
          </section>

          <section className="extra-stats">
            <div className="extra-stat">
              <span>{t("ref.joined")}</span>
              <strong>{info.joined ?? 0}</strong>
            </div>
            <div className="extra-stat">
              <span>{t("ref.approved")}</span>
              <strong>{info.approved ?? 0}</strong>
            </div>
            <div className="extra-stat">
              <span>{t("ref.rewarded")}</span>
              <strong>{info.rewarded ?? 0}</strong>
            </div>
            {Number(info.freeLoans) > 0 && (
              <div className="extra-stat gold">
                <span>{t("ref.free_loans")}</span>
                <strong>{info.freeLoans}</strong>
              </div>
            )}
          </section>

          {info.reward && (
            <section className="extra-card">
              <span className="extra-label">{t("ref.reward")}</span>
              <p className="extra-text">{info.reward}</p>
            </section>
          )}

          <section className="extra-card">
            <span className="extra-label">{t("ref.how")}</span>
            <ol className="extra-steps">
              <li>{t("ref.step1")}</li>
              <li>{t("ref.step2")}</li>
              <li>{t("ref.step3")}</li>
            </ol>
          </section>
        </>
      )}
    </div>
  );
}

export default Referrals;
