import { useState } from "react";
import { Link } from "react-router-dom";
import emailjs from "@emailjs/browser";
import { Helmet } from "react-helmet-async";
import {
  InstagramIcon,
  TiktokIcon,
  FacebookIcon,
  XIcon,
  MailIcon,
  MapPinIcon,
} from "../components/Icons";
import { useAuth } from "../context/AuthContext";
import { useFlash } from "../context/ToastContext.jsx";

const SOCIALS = [
  { name: "Instagram", href: "https://www.instagram.com/exclusive_123ng_", Icon: InstagramIcon },
  { name: "TikTok", href: "https://www.tiktok.com/@exclusive_123ng_", Icon: TiktokIcon },
  { name: "Facebook", href: "https://www.facebook.com/profile.php?id=61592838402415", Icon: FacebookIcon },
  { name: "X (Twitter)", href: "https://x.com/ExclusiveCeaan", Icon: XIcon },
];

// Help & support inside the member dashboard: same contact details and the
// same message form as the website's Contact page, with name and email filled in.
export default function MemberHelp() {
  const { user } = useAuth();
  const [form, setForm] = useState({
    name: user?.fullName || "",
    email: user?.email || "",
    message: "",
  });
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useFlash(error, "error");

  const update = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await emailjs.send(
        "service_d56cryw",
        "template_6zwpl6a",
        { name: form.name, email: form.email, message: form.message },
        { publicKey: "o1rhkAGqd8Lb7jTk5" },
      );
      setSent(true);
    } catch (err) {
      console.error("Email sending failed:", err);
      setError("We couldn't send your message. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="member-info-page">
      <Helmet>
        <title>Help & support | Exclusive Cooperative</title>
      </Helmet>
      <Link to="/settings#help" className="member-back">
        ‹ Back to Settings
      </Link>

      <div className="member-info-card">
        <p className="member-eyebrow">Help &amp; support</p>
        <h2>We're here to help</h2>
        <p className="member-info-intro">
          Questions about your savings, loans or account? Send us a message —
          we typically respond within 24–48 hours.
        </p>

        <div className="help-grid">
          <div className="help-contact">
            <div className="help-item">
              <span className="help-ic"><MailIcon size={18} /></span>
              <div>
                <strong>Email</strong>
                <a href="mailto:exclusivecooperative@gmail.com">exclusivecooperative@gmail.com</a>
              </div>
            </div>
            <div className="help-item">
              <span className="help-ic"><MapPinIcon size={18} /></span>
              <div>
                <strong>Location</strong>
                <span>Oshodi/Isolo, Lagos</span>
              </div>
            </div>
            <div className="help-item help-social-row">
              <strong>Follow us</strong>
              <div className="help-socials">
                {SOCIALS.map(({ name, href, Icon }) => (
                  <a key={name} href={href} target="_blank" rel="noreferrer" aria-label={name} title={name}>
                    <Icon size={18} />
                  </a>
                ))}
              </div>
            </div>
            <div className="help-links">
              <Link to="/legal/privacy">Privacy policy</Link>
              <Link to="/legal/terms">Terms &amp; conditions</Link>
              <Link to="/settings/delete-account">Delete account</Link>
            </div>
          </div>

          <div className="help-form-wrap">
            {sent ? (
              <div className="help-sent">
                <span>✓</span>
                <h3>Message sent</h3>
                <p>
                  Thanks, {form.name.split(" ")[0] || "there"} — we'll get back to you soon.
                </p>
                <button
                  type="button"
                  className="help-send"
                  onClick={() => {
                    setSent(false);
                    setForm((p) => ({ ...p, message: "" }));
                  }}
                >
                  Send another message
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="help-form">
                <label htmlFor="help-name">Full name *</label>
                <input id="help-name" type="text" required value={form.name} onChange={update("name")} />
                <label htmlFor="help-email">Email address *</label>
                <input id="help-email" type="email" required value={form.email} onChange={update("email")} />
                <label htmlFor="help-message">Message *</label>
                <textarea id="help-message" rows={5} required value={form.message} onChange={update("message")} />
                <button type="submit" className="help-send" disabled={loading}>
                  {loading ? "Sending..." : "Send message"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
