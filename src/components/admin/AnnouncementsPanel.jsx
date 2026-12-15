import { useCallback, useEffect, useState } from "react";
import request from "../../utils/api";
import { when } from "./adminFormat";
import "../../styles/admin-announce.css";

const AUDIENCES = [
  ["all", "All members"],
  ["borrowers", "Members with a running loan"],
];

function AnnouncementsPanel({ token }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [days, setDays] = useState(3);
  const [sendPush, setSendPush] = useState(true);
  const [showBanner, setShowBanner] = useState(true);
  const [count, setCount] = useState(null);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await request("/admin/announcements", { token });
      setItems(data.announcements || []);
    } catch (err) {
      setError(err.message || "Could not load the announcements.");
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setCount(null);
    request(`/admin/announcements/audience?audience=${audience}`, { token })
      .then((d) => setCount(d.count))
      .catch(() => setCount(null));
  }, [audience, token]);

  const valid = title.trim().length >= 3 && body.trim().length >= 5 && (sendPush || showBanner);

  const submit = async (event) => {
    event.preventDefault();
    if (!valid || busy) return;
    const who = count == null ? "the selected members" : `${count} member${count === 1 ? "" : "s"}`;
    if (!window.confirm(`Send this notice to ${who}? A push alert cannot be recalled once sent.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await request("/admin/announcements", {
        method: "POST",
        token,
        body: { title: title.trim(), body: body.trim(), audience, days, sendPush, showBanner },
      });
      const a = data.announcement;
      setNotice(
        sendPush
          ? `Sent to ${a.pushed} of ${a.recipients} members.${showBanner ? " The banner is live on the app Home screen." : ""}`
          : "The banner is live on the app Home screen.",
      );
      setTitle("");
      setBody("");
      load();
    } catch (err) {
      setError(err.message || "The announcement could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  const takeDown = async (item) => {
    if (!window.confirm("Remove this banner from the app now?")) return;
    try {
      await request(`/admin/announcements/${item.id}`, { method: "DELETE", token });
      load();
    } catch (err) {
      setError(err.message || "Could not remove the banner.");
    }
  };

  return (
    <>
      <div className="admin-page-heading">
        <div>
          <p className="eyebrow">Communication</p>
          <h1>Announcements</h1>
          <p className="admin-subtitle">
            Send a notice to members' phones and show it as a banner on the app's Home screen.
          </p>
        </div>
      </div>

      {error ? <div className="svc-alert error" role="alert">{error}</div> : null}
      {notice ? <div className="svc-alert ok" role="status">{notice}</div> : null}

      <div className="ann-grid">
        <form className="ann-card ann-form" onSubmit={submit}>
          <h3>New announcement</h3>
          <label>
            Title
            <input type="text" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Office closed on Friday" />
          </label>
          <label>
            Message
            <textarea value={body} maxLength={600} rows={4} onChange={(e) => setBody(e.target.value)} placeholder="Keep it short and clear." />
            <span className="ann-count">{body.length}/600</span>
          </label>
          <div className="ann-row">
            <label>
              Send to
              <select value={audience} onChange={(e) => setAudience(e.target.value)}>
                {AUDIENCES.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label>
              Show banner for
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={!showBanner}>
                {[1, 2, 3, 7, 14, 30].map((d) => (
                  <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="ann-checks">
            <label><input type="checkbox" checked={sendPush} onChange={(e) => setSendPush(e.target.checked)} /> Push notification</label>
            <label><input type="checkbox" checked={showBanner} onChange={(e) => setShowBanner(e.target.checked)} /> Home banner</label>
          </div>
          <p className="ann-audience">
            {count == null ? "Counting members…" : `This will reach ${count} member${count === 1 ? "" : "s"}.`}
          </p>
          <button className="ann-send" type="submit" disabled={!valid || busy}>
            {busy ? "Sending…" : "Send announcement"}
          </button>
        </form>

        <div className="ann-card">
          <h3>Preview on the app</h3>
          <div className="ann-preview">
            <small>Notice from the office</small>
            <strong>{title.trim() || "Your title appears here"}</strong>
            <p>{body.trim() || "Your message appears here."}</p>
          </div>
          <h3 style={{ marginTop: 22 }}>Recent</h3>
          {items.length === 0 ? <p className="svc-empty">Nothing sent yet.</p> : null}
          <ul className="ann-history">
            {items.map((a) => (
              <li key={a.id}>
                <header>
                  <strong>{a.title}</strong>
                  <span className={`ann-pill ${a.live ? "live" : ""}`}>
                    {a.live ? "Banner live" : a.cancelledAt ? "Removed" : "Ended"}
                  </span>
                </header>
                <p>{a.body}</p>
                <span className="ann-meta">
                  {when(a.createdAt)} · {a.audience === "borrowers" ? "Borrowers" : "All members"} ·{" "}
                  {a.sendPush ? `${a.pushed}/${a.recipients} notified` : "no push"}
                  {a.createdByName ? ` · ${a.createdByName}` : ""}
                </span>
                {a.live ? (
                  <div><button type="button" className="ann-take" onClick={() => takeDown(a)}>Remove banner</button></div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

export default AnnouncementsPanel;
