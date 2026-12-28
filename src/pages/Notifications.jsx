import { useCallback, useEffect, useState } from "react";
import { FaBell } from "react-icons/fa";
import { useAuth } from "../context/AuthContext";
import { useT } from "../context/LanguageContext";
import request from "../utils/api";
import "../styles/member-extras.css";

const PAGE = 20;

const when = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/** Every notification, newest first. */
function Notifications() {
  const { user } = useAuth();
  const { t } = useT();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    try {
      const data = await request("/notifications", { token: user?.token });
      setItems(Array.isArray(data) ? data : []);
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

  const unread = items.filter((n) => !n.isRead).length;

  const markRead = async (item) => {
    if (item.isRead) return;
    setItems((prev) => prev.map((n) => (n._id === item._id ? { ...n, isRead: true } : n)));
    try {
      await request(`/notifications/${item._id}/read`, { method: "PATCH", token: user?.token });
    } catch {
      /* it will show as unread again on the next refresh */
    }
  };

  const markAll = async () => {
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await request("/notifications/read-all", { method: "PATCH", token: user?.token });
    } catch {
      load();
    }
  };

  return (
    <div className="extra-page">
      <header className="extra-head with-action">
        <div>
          <h2>{t("notif.title")}</h2>
          <p>{t("notif.unread", { n: unread })}</p>
        </div>
        {unread > 0 && (
          <button type="button" className="extra-btn ghost" onClick={markAll}>
            {t("notif.mark_all")}
          </button>
        )}
      </header>

      {error && <div className="extra-error">{error}</div>}

      {loading ? (
        <div className="extra-card">...</div>
      ) : items.length === 0 ? (
        <div className="extra-card extra-empty">
          <FaBell /> {t("notif.none")}
        </div>
      ) : (
        <>
          <div className="notif-list">
            {items.slice(0, shown).map((item) => (
              <button
                type="button"
                key={item._id}
                className={`notif-item ${item.isRead ? "" : "unread"}`}
                onClick={() => markRead(item)}
              >
                <span className="notif-dot" />
                <span className="notif-body">
                  <strong>{item.title}</strong>
                  <span>{item.message}</span>
                  <small>{when(item.createdAt)}</small>
                </span>
              </button>
            ))}
          </div>
          {items.length > shown && (
            <button
              type="button"
              className="extra-btn ghost center"
              onClick={() => setShown((n) => n + PAGE)}
            >
              {t("notif.load_more")}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export default Notifications;
