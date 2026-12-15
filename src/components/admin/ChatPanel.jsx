import { useCallback, useEffect, useRef, useState } from "react";
import request from "../../utils/api";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../utils/adminAccess";
import { when } from "./adminFormat";
import "../../styles/admin-chat.css";

const POLL_LIST_MS = 10000;
const POLL_THREAD_MS = 5000;

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "?";

const shortTime = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "numeric", month: "short" });
};

function Avatar({ member }) {
  return member?.avatarUrl ? (
    <img className="chat-avatar" src={member.avatarUrl} alt="" />
  ) : (
    <span className="chat-avatar chat-avatar-fallback">{initials(member?.fullName)}</span>
  );
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Edit the reusable replies the office can insert into a message.
function QuickRepliesModal({ token, replies, onChange, onClose }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reset = () => {
    setTitle("");
    setBody("");
    setEditing(null);
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing) {
        const data = await request(`/admin/chat/quick-replies/${editing}`, {
          method: "PATCH",
          token,
          body: { title, text: body },
        });
        onChange(replies.map((r) => (r.id === editing ? data.reply : r)));
      } else {
        const data = await request("/admin/chat/quick-replies", { method: "POST", token, body: { title, text: body } });
        onChange([...replies, data.reply]);
      }
      reset();
    } catch (err) {
      setError(err.message || "Could not save the reply.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (reply) => {
    if (!window.confirm(`Delete the quick reply "${reply.title}"?`)) return;
    try {
      await request(`/admin/chat/quick-replies/${reply.id}`, { method: "DELETE", token });
      onChange(replies.filter((r) => r.id !== reply.id));
      if (editing === reply.id) reset();
    } catch (err) {
      setError(err.message || "Could not delete the reply.");
    }
  };

  return (
    <div className="chat-modal-back" role="dialog" aria-modal="true" aria-label="Quick replies" onClick={onClose}>
      <div className="chat-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <h3>Quick replies</h3>
          <button type="button" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="chat-modal-body">
          <ul className="chat-qr-list">
            {replies.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.title}</strong>
                  <p>{r.text}</p>
                </div>
                <span>
                  <button type="button" onClick={() => { setEditing(r.id); setTitle(r.title); setBody(r.text); }}>Edit</button>
                  <button type="button" className="danger" onClick={() => remove(r)}>Delete</button>
                </span>
              </li>
            ))}
            {replies.length === 0 ? <li className="chat-empty">No quick replies yet.</li> : null}
          </ul>

          <form onSubmit={save} className="chat-qr-form">
            <h4>{editing ? "Edit reply" : "Add a reply"}</h4>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short title, e.g. Withdrawal timing" maxLength={40} />
            <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="The message the member will receive" rows={3} maxLength={1000} />
            {error ? <p className="chat-error" role="alert">{error}</p> : null}
            <div className="chat-modal-actions">
              {editing ? <button type="button" onClick={reset}>Cancel edit</button> : null}
              <button type="submit" className="primary" disabled={busy || !title.trim() || !body.trim()}>
                {busy ? "Saving…" : editing ? "Save changes" : "Add reply"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

// Days and times the app tells members the office answers.
function OfficeHoursModal({ token, canEdit, onClose }) {
  const [hours, setHours] = useState(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    request("/admin/chat/hours", { token })
      .then((d) => {
        setHours(d.hours);
        setPreview(d.preview?.text || "");
      })
      .catch((err) => setError(err.message || "Could not load the office hours."));
  }, [token]);

  const toggleDay = (d) =>
    setHours((h) => ({ ...h, days: h.days.includes(d) ? h.days.filter((x) => x !== d) : [...h.days, d].sort() }));

  const save = async () => {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const d = await request("/admin/chat/hours", { method: "PUT", token, body: hours });
      setHours(d.hours);
      setPreview(d.preview?.text || "");
      setSaved(true);
    } catch (err) {
      setError(err.message || "Could not save the office hours.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chat-modal-back" role="dialog" aria-modal="true" aria-label="Office hours" onClick={onClose}>
      <div className="chat-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <h3>Office hours</h3>
          <button type="button" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="chat-modal-body">
          {!hours ? (
            <p className="chat-empty">{error || "Loading…"}</p>
          ) : (
            <>
              <p className="chat-hint">Members can always send a message. These hours only decide what the app tells them.</p>
              <label className="chat-check">
                <input type="checkbox" checked={hours.enabled} disabled={!canEdit} onChange={(e) => setHours({ ...hours, enabled: e.target.checked })} />
                Show office hours in the app
              </label>
              <div className="chat-days" aria-label="Days">
                {DAY_LABELS.map((label, d) => (
                  <button
                    key={label}
                    type="button"
                    className={hours.days.includes(d) ? "on" : ""}
                    disabled={!canEdit || !hours.enabled}
                    onClick={() => toggleDay(d)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="chat-times">
                <label>
                  From
                  <input type="time" value={hours.start} disabled={!canEdit || !hours.enabled} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
                </label>
                <label>
                  To
                  <input type="time" value={hours.end} disabled={!canEdit || !hours.enabled} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
                </label>
              </div>
              <p className="chat-hint">Members see: <strong>{hours.enabled ? preview || "…" : "nothing (hours hidden)"}</strong></p>
              {!canEdit ? <p className="chat-hint">Only a supervisor can change the hours.</p> : null}
              {error ? <p className="chat-error" role="alert">{error}</p> : null}
              {saved ? <p className="chat-ok">Saved.</p> : null}
              {canEdit ? (
                <div className="chat-modal-actions">
                  <button type="button" className="primary" onClick={save} disabled={busy}>
                    {busy ? "Saving…" : "Save hours"}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ChatPanel({ token }) {
  const { user: me } = useAuth();
  const canEditHours = hasPermission(me, "settings.manage");
  const [staff, setStaff] = useState([]);
  const [replies, setReplies] = useState([]);
  const [showReplies, setShowReplies] = useState(false);
  const [manageReplies, setManageReplies] = useState(false);
  const [showHours, setShowHours] = useState(false);
  const [threads, setThreads] = useState([]);
  const [counts, setCounts] = useState({ open: 0, waiting: 0 });
  const [filter, setFilter] = useState("open"); // open | waiting | mine | unassigned | closed | all
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [listError, setListError] = useState("");
  const [loadingList, setLoadingList] = useState(true);

  const [activeId, setActiveId] = useState(null);
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const bottomRef = useRef(null);
  const fileRef = useRef(null);
  const lastAtRef = useRef(null);
  const activeRef = useRef(null);
  activeRef.current = activeId;

  // Officers and saved replies are loaded once.
  useEffect(() => {
    request("/admin/chat/staff", { token }).then((d) => setStaff(d.staff || [])).catch(() => {});
    request("/admin/chat/quick-replies", { token }).then((d) => setReplies(d.replies || [])).catch(() => {});
  }, [token]);

  // Wait a moment after typing before searching.
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(id);
  }, [search]);

  const loadList = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filter === "open") params.set("status", "open");
      if (filter === "closed") params.set("status", "closed");
      if (filter === "waiting") params.set("unread", "1");
      if (filter === "mine") params.set("assigned", "me");
      if (filter === "unassigned") {
        params.set("assigned", "none");
        params.set("status", "open");
      }
      if (query) params.set("q", query);
      const data = await request(`/admin/chat/threads?${params}`, { token });
      setThreads(data.threads || []);
      setCounts(data.counts || { open: 0, waiting: 0 });
      setListError("");
    } catch (err) {
      setListError(err.message || "Could not load the conversations.");
    } finally {
      setLoadingList(false);
    }
  }, [token, filter, query]);

  useEffect(() => {
    setLoadingList(true);
    loadList();
    const id = setInterval(() => {
      if (!document.hidden) loadList();
    }, POLL_LIST_MS);
    return () => clearInterval(id);
  }, [loadList]);

  const scrollDown = () =>
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: "end" }));

  // Opens a conversation (all messages) or fetches only the new ones.
  const loadThread = useCallback(
    async (id, { onlyNew = false } = {}) => {
      try {
        const after = onlyNew && lastAtRef.current ? `?after=${encodeURIComponent(lastAtRef.current)}` : "";
        const data = await request(`/admin/chat/threads/${id}/messages${after}`, { token });
        if (activeRef.current !== id) return; // the office switched conversations
        setThread(data.thread);
        if (onlyNew) {
          if (data.messages.length) {
            setMessages((old) => {
              const seen = new Set(old.map((m) => m.id));
              return [...old, ...data.messages.filter((m) => !seen.has(m.id))];
            });
            lastAtRef.current = data.messages[data.messages.length - 1].createdAt;
            scrollDown();
          }
        } else {
          setMessages(data.messages);
          lastAtRef.current = data.messages.length ? data.messages[data.messages.length - 1].createdAt : null;
          scrollDown();
        }
        setError("");
      } catch (err) {
        if (activeRef.current === id && !onlyNew) setError(err.message || "Could not load the messages.");
      }
    },
    [token],
  );

  useEffect(() => {
    if (!activeId) return undefined;
    setMessages([]);
    setThread(null);
    setText("");
    setPhoto(null);
    setError("");
    lastAtRef.current = null;
    loadThread(activeId).then(loadList);
    const id = setInterval(() => {
      if (!document.hidden) loadThread(activeId, { onlyNew: true });
    }, POLL_THREAD_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const send = async (event) => {
    event.preventDefault();
    if (sending || !activeId || (!text.trim() && !photo)) return;
    setSending(true);
    setError("");
    try {
      const form = new FormData();
      form.append("text", text.trim());
      form.append("clientId", `a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      if (photo) form.append("image", photo);
      const data = await request(`/admin/chat/threads/${activeId}/messages`, {
        method: "POST",
        token,
        body: form,
        isFormData: true,
      });
      setMessages((old) => (old.some((m) => m.id === data.message.id) ? old : [...old, data.message]));
      lastAtRef.current = data.message.createdAt;
      setText("");
      setPhoto(null);
      if (fileRef.current) fileRef.current.value = "";
      scrollDown();
      loadList();
    } catch (err) {
      setError(err.message || "The reply could not be sent.");
    } finally {
      setSending(false);
    }
  };

  const setStatus = async (status) => {
    if (!activeId) return;
    if (status === "closed" && !window.confirm("Close this conversation? It reopens if the member writes again.")) {
      return;
    }
    try {
      const data = await request(`/admin/chat/threads/${activeId}`, {
        method: "PATCH",
        token,
        body: { status },
      });
      setThread(data.thread);
      loadList();
    } catch (err) {
      setError(err.message || "Could not update the conversation.");
    }
  };

  const assign = async (value) => {
    if (!activeId) return;
    try {
      const data = await request(`/admin/chat/threads/${activeId}`, {
        method: "PATCH",
        token,
        body: { assignTo: value || null },
      });
      setThread(data.thread);
      loadList();
    } catch (err) {
      setError(err.message || "Could not assign the conversation.");
    }
  };

  const insertReply = (reply) => {
    const first = String(thread?.member?.fullName || "").split(" ")[0];
    setText((old) => (old ? `${old}\n${reply.text}` : reply.text).replace(/\{name\}/g, first));
    setShowReplies(false);
  };

  const onPick = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError("Only JPG, PNG or WebP photos can be sent.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("That photo is too large (5 MB maximum).");
      event.target.value = "";
      return;
    }
    setError("");
    setPhoto(file);
  };

  const FILTERS = [
    ["open", `Open (${counts.open})`],
    ["waiting", `Waiting (${counts.waiting})`],
    ["mine", "Mine"],
    ["unassigned", "Unassigned"],
    ["closed", "Closed"],
    ["all", "All"],
  ];

  return (
    <>
      <div className="admin-page-heading">
        <div>
          <p className="eyebrow">Support</p>
          <h1>Member Chat</h1>
          <p className="admin-subtitle">
            Members write to the office from the mobile app. Replies reach them as a push alert.
          </p>
        </div>
        <button type="button" className="chat-status-btn" onClick={() => setShowHours(true)}>
          Office hours
        </button>
      </div>

      <div className={`chat-shell ${activeId ? "has-active" : ""}`}>
        <aside className="chat-list" aria-label="Conversations">
          <div className="chat-list-top">
            <input
              type="search"
              placeholder="Search name, email or member ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search conversations"
            />
            <div className="chat-filters" role="tablist">
              {FILTERS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  className={filter === key ? "on" : ""}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="chat-rows">
            {listError ? <p className="chat-empty error">{listError}</p> : null}
            {!listError && !loadingList && threads.length === 0 ? (
              <p className="chat-empty">No conversations here yet.</p>
            ) : null}
            {threads.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`chat-row ${t.id === activeId ? "active" : ""} ${t.unread ? "unread" : ""}`}
                onClick={() => setActiveId(t.id)}
              >
                <Avatar member={t.member} />
                <span className="chat-row-main">
                  <span className="chat-row-top">
                    <strong>{t.member?.fullName || "Member"}</strong>
                    <time>{shortTime(t.lastMessageAt)}</time>
                  </span>
                  <span className="chat-row-bottom">
                    <span className="chat-preview">
                      {t.lastSender === "admin" ? "You: " : ""}
                      {t.lastMessagePreview || "—"}
                    </span>
                    {t.unread ? <span className="chat-count">{t.unread}</span> : null}
                  </span>
                  <span className="chat-tags">
                    {t.topic ? <span className="chat-topic">{t.topic}</span> : null}
                    {t.assignedToName ? (
                      <span className="chat-owner">{t.assignedTo === me?._id || t.assignedTo === me?.id ? "You" : t.assignedToName}</span>
                    ) : t.status === "open" ? (
                      <span className="chat-owner none">Unassigned</span>
                    ) : null}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </aside>

        <section className="chat-thread" aria-label="Conversation">
          {!activeId ? (
            <div className="chat-placeholder">Choose a conversation to read and reply.</div>
          ) : (
            <>
              <header className="chat-thread-head">
                <button type="button" className="chat-back" onClick={() => setActiveId(null)} aria-label="Back to conversations">
                  ←
                </button>
                <Avatar member={thread?.member} />
                <div className="chat-thread-who">
                  <strong>{thread?.member?.fullName || "Loading…"}</strong>
                  <span>
                    {[thread?.member?.memberId, thread?.member?.email].filter(Boolean).join(" · ")}
                  </span>
                </div>
                {thread ? (
                  <select
                    className="chat-assign"
                    aria-label="Assigned to"
                    value={thread.assignedTo || ""}
                    onChange={(e) => assign(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                {thread ? (
                  <button
                    type="button"
                    className="chat-status-btn"
                    onClick={() => setStatus(thread.status === "closed" ? "open" : "closed")}
                  >
                    {thread.status === "closed" ? "Reopen" : "Close"}
                  </button>
                ) : null}
              </header>

              <div className="chat-messages">
                {messages.map((m) => (
                  <div key={m.id} className={`chat-bubble ${m.sender === "admin" ? "mine" : "theirs"}`}>
                    {m.imageUrl ? (
                      <a href={m.imageUrl} target="_blank" rel="noreferrer">
                        <img src={m.imageUrl} alt="Attached" loading="lazy" />
                      </a>
                    ) : null}
                    {m.text ? <p>{m.text}</p> : null}
                    <small title={when(m.createdAt)}>
                      {m.sender === "admin" && m.senderName ? `${m.senderName} · ` : ""}
                      {shortTime(m.createdAt)}
                    </small>
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>

              {thread?.status === "closed" ? (
                <p className="chat-closed-note">This conversation is closed. Replying will reopen it.</p>
              ) : null}
              {error ? <p className="chat-error" role="alert">{error}</p> : null}

              <form className="chat-compose" onSubmit={send}>
                {showReplies ? (
                  <div className="chat-qr-menu" role="menu">
                    {replies.map((r) => (
                      <button key={r.id} type="button" role="menuitem" onClick={() => insertReply(r)}>
                        <strong>{r.title}</strong>
                        <span>{r.text}</span>
                      </button>
                    ))}
                    {replies.length === 0 ? <p className="chat-empty">No quick replies yet.</p> : null}
                    <button type="button" className="manage" onClick={() => { setShowReplies(false); setManageReplies(true); }}>
                      Manage quick replies…
                    </button>
                  </div>
                ) : null}
                {photo ? (
                  <div className="chat-photo-chip">
                    {photo.name}
                    <button type="button" onClick={() => { setPhoto(null); if (fileRef.current) fileRef.current.value = ""; }} aria-label="Remove photo">
                      ✕
                    </button>
                  </div>
                ) : null}
                <div className="chat-compose-row">
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onPick} />
                  <button type="button" className="chat-attach" onClick={() => fileRef.current?.click()} aria-label="Attach a photo">
                    📎
                  </button>
                  <button
                    type="button"
                    className="chat-attach"
                    onClick={() => setShowReplies((v) => !v)}
                    aria-label="Quick replies"
                    aria-expanded={showReplies}
                    title="Quick replies"
                  >
                    ⚡
                  </button>
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Type your reply…"
                    rows={2}
                    maxLength={1000}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) send(e);
                    }}
                  />
                  <button type="submit" className="chat-send" disabled={sending || (!text.trim() && !photo)}>
                    {sending ? "Sending…" : "Send"}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      {manageReplies ? (
        <QuickRepliesModal token={token} replies={replies} onChange={setReplies} onClose={() => setManageReplies(false)} />
      ) : null}
      {showHours ? <OfficeHoursModal token={token} canEdit={canEditHours} onClose={() => setShowHours(false)} /> : null}
    </>
  );
}

export default ChatPanel;
