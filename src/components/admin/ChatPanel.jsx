import { useCallback, useEffect, useRef, useState } from "react";
import request from "../../utils/api";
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

function ChatPanel({ token }) {
  const [threads, setThreads] = useState([]);
  const [counts, setCounts] = useState({ open: 0, waiting: 0 });
  const [filter, setFilter] = useState("open"); // open | waiting | closed | all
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
                  {t.topic ? <span className="chat-topic">{t.topic}</span> : null}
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
    </>
  );
}

export default ChatPanel;
