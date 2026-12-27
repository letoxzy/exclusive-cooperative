import { useCallback, useEffect, useState } from "react";
import { FaBell } from "react-icons/fa6";
import { useAuth } from "../context/AuthContext";
import request from "../utils/api";
import "../styles/navbar.css";

function timeAgo(date) {
  if (!date) return "Recently";
  const when = new Date(date);
  if (Number.isNaN(when.getTime())) return "Recently";
  const seconds = Math.floor((Date.now() - when) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return when.toLocaleDateString();
}

/** The notification bell for the member sidebar layout. */
function MemberNotifications() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!user?._id) {
      setItems([]);
      return;
    }
    try {
      setLoading(true);
      const data = await request("/notifications", { token: user.token });
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Failed to load notifications:", err);
    } finally {
      setLoading(false);
    }
  }, [user?._id, user?.token]);

  useEffect(() => {
    if (!user?._id) return undefined;
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [user?._id, load]);

  useEffect(() => {
    const away = (event) => {
      if (!event.target.closest(".member-notification")) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);

  const unread = items.filter((item) => !item.isRead).length;

  const markRead = async (item) => {
    if (item.isRead) return;
    try {
      await request(`/notifications/${item._id}/read`, {
        method: "PATCH",
        token: user.token,
      });
      setItems((prev) =>
        prev.map((n) => (n._id === item._id ? { ...n, isRead: true } : n)),
      );
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  };

  const markAll = async () => {
    if (!unread) return;
    try {
      await request("/notifications/read-all", {
        method: "PATCH",
        token: user.token,
      });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      console.error("Failed to mark all notifications as read:", err);
    }
  };

  return (
    <div className="navbar-notification-wrapper member-notification">
      <button
        type="button"
        className="navbar-notification-btn"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Notifications"
        title="Notifications"
      >
        <FaBell />
        {unread > 0 && (
          <span className="navbar-notification-count">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="navbar-notification-dropdown">
          <div className="navbar-notification-header">
            <div>
              <h3>Notifications</h3>
              <span>{unread} unread</span>
            </div>
            {unread > 0 && (
              <button
                type="button"
                className="navbar-mark-read-btn"
                onClick={markAll}
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="navbar-notification-list">
            {loading && items.length === 0 ? (
              <div className="navbar-notification-empty">
                <p>Loading notifications...</p>
              </div>
            ) : items.length === 0 ? (
              <div className="navbar-notification-empty">
                <FaBell />
                <p>No notifications</p>
                <span>You're all caught up.</span>
              </div>
            ) : (
              items.slice(0, 10).map((item) => (
                <button
                  type="button"
                  key={item._id}
                  className={`navbar-notification-item ${
                    !item.isRead ? "unread" : ""
                  }`}
                  onClick={() => markRead(item)}
                >
                  <span className="navbar-notification-dot" />
                  <div className="navbar-notification-content">
                    <strong>{item.title}</strong>
                    <p>{item.message}</p>
                    <small>{timeAgo(item.createdAt)}</small>
                  </div>
                </button>
              ))
            )}
          </div>

          {items.length > 10 && (
            <div className="navbar-notification-footer">
              Showing the 10 most recent notifications
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default MemberNotifications;
