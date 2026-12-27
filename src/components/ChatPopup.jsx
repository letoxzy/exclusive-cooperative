import { useCallback, useEffect, useRef, useState } from "react";
import {
  FaCommentDots,
  FaTimes,
  FaPaperclip,
  FaPaperPlane,
  FaCircleNotch,
  FaTimesCircle,
} from "react-icons/fa";
import { useAuth } from "../context/AuthContext";
import request from "../utils/api";
import "../styles/chat-popup.css";

const TOPICS = ["Loan help", "Payment issue", "Withdrawal", "Other"];
const POLL_MS = 4000; // while the chat is open
const UNREAD_MS = 30000; // while it is closed
const MAX_LENGTH = 1000;
const MAX_PHOTO = 5 * 1024 * 1024;

const newClientId = () =>
  `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const clock = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("en-NG", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString("en-NG", { day: "numeric", month: "short" })}, ${time}`;
};

/**
 * Chat with the cooperative office: a round button at the bottom right that
 * opens a chat window, the same conversation as in the mobile app.
 */
function ChatPopup() {
  const { user } = useAuth();
  const token = user?.token;

  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [text, setText] = useState("");
  const [topic, setTopic] = useState("");
  const [photo, setPhoto] = useState(null); // { file, url }
  const [notice, setNotice] = useState("");
  const [viewing, setViewing] = useState("");
  const [hours, setHours] = useState(null);

  const scroller = useRef(null);
  const lastAt = useRef(undefined);
  const busy = useRef(false);
  const fileInput = useRef(null);

  const toEnd = () =>
    setTimeout(() => {
      const el = scroller.current;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }, 60);

  // Adds server messages, replacing any local copy of the same message.
  const merge = useCallback((incoming) => {
    if (!incoming.length) return;
    setRows((old) => {
      const known = new Set(old.filter((r) => !r.state).map((r) => r.id));
      const fresh = incoming.filter((m) => !known.has(m.id));
      if (!fresh.length) return old;
      const sentIds = new Set(fresh.map((m) => m.clientId).filter(Boolean));
      return [
        ...old.filter((r) => !(r.state && sentIds.has(r.clientId))),
        ...fresh,
      ];
    });
    lastAt.current = incoming[incoming.length - 1].createdAt;
    toEnd();
  }, []);

  const refresh = useCallback(
    async (first = false) => {
      if (busy.current || !token) return;
      busy.current = true;
      try {
        const query =
          !first && lastAt.current
            ? `?after=${encodeURIComponent(lastAt.current)}`
            : "";
        const data = await request(`/chat${query}`, { token });
        const messages = Array.isArray(data?.messages) ? data.messages : [];
        setStatus(data?.thread?.status ?? null);
        if (first) {
          setRows((old) => [...messages, ...old.filter((r) => r.state)]);
          lastAt.current = messages.length
            ? messages[messages.length - 1].createdAt
            : undefined;
          toEnd();
        } else {
          merge(messages);
        }
        setUnread(0);
        setLoadError("");
      } catch {
        if (first) {
          setLoadError(
            "We could not load your messages. Check your internet connection and try again.",
          );
        }
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [merge, token],
  );

  // Quietly count the office's new replies while the chat is closed.
  useEffect(() => {
    if (open || !token) return undefined;
    let alive = true;
    const check = async () => {
      if (document.hidden) return;
      try {
        const data = await request("/chat/unread", { token });
        if (alive) setUnread(Number(data?.unread) || 0);
      } catch {
        /* offline or busy: keep the last number */
      }
    };
    check();
    const id = setInterval(check, UNREAD_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [open, token]);

  // While open: load the conversation, then keep looking for replies.
  useEffect(() => {
    if (!open || !token) return undefined;
    setLoading(true);
    refresh(true);
    let alive = true;
    request("/chat/hours", { token })
      .then((h) => {
        if (!alive) return;
        setHours({
          enabled: Boolean(h?.enabled),
          open: h?.open !== false,
          text: String(h?.text || ""),
          assignedToName: String(h?.assignedToName || ""),
        });
      })
      .catch(() => {});
    const id = setInterval(() => {
      if (!document.hidden) refresh(false);
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [open, token, refresh]);

  useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  // Escape closes the chat (or the photo viewer first).
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      if (viewing) setViewing("");
      else setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, viewing]);

  // Free the preview picture of a photo that was removed or sent.
  useEffect(() => () => photo && URL.revokeObjectURL(photo.url), [photo]);

  const pickPhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setNotice("Please choose a JPG, PNG or WEBP photo.");
      return;
    }
    if (file.size > MAX_PHOTO) {
      setNotice("That photo is too large. Please choose one under 5 MB.");
      return;
    }
    setPhoto({ file, url: URL.createObjectURL(file) });
  };

  const deliver = async (row) => {
    setRows((old) =>
      old.map((r) =>
        r.clientId === row.clientId ? { ...r, state: "sending" } : r,
      ),
    );
    try {
      const body = new FormData();
      body.append("text", row.text);
      body.append("clientId", row.clientId);
      if (row.topic) body.append("topic", row.topic);
      if (row.file) body.append("image", row.file, row.file.name);

      const data = await request("/chat/messages", {
        method: "POST",
        body,
        isFormData: true,
        token,
      });
      const saved = data.message;
      setRows((old) => {
        // The poll may already have brought this message in.
        const without = old.filter((r) => r.clientId !== row.clientId);
        return without.some((r) => r.id === saved.id)
          ? without
          : [...without, saved];
      });
      lastAt.current = saved.createdAt;
      setStatus("open");
    } catch (err) {
      setRows((old) =>
        old.map((r) =>
          r.clientId === row.clientId ? { ...r, state: "failed" } : r,
        ),
      );
      setNotice(err?.message || "Message not sent. Click it to try again.");
    }
  };

  const send = () => {
    const clean = text.trim();
    if (!clean && !photo) return;
    if (clean.length > MAX_LENGTH) {
      setNotice(`Please keep your message under ${MAX_LENGTH} characters.`);
      return;
    }
    const clientId = newClientId();
    const row = {
      id: `local-${clientId}`,
      clientId,
      sender: "member",
      senderName: "",
      text: clean,
      imageUrl: "",
      imageUri: photo?.url,
      file: photo?.file,
      topic: topic || undefined,
      createdAt: new Date().toISOString(),
      state: "sending",
    };
    setRows((old) => [...old, row]);
    setText("");
    setPhoto(null);
    toEnd();
    deliver(row);
  };

  const onKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  if (!token) return null;

  const empty = !loading && !loadError && rows.length === 0;
  const canSend = Boolean(text.trim() || photo);

  return (
    <>
      {!open && (
        <button
          type="button"
          className="chat-fab"
          onClick={() => setOpen(true)}
          aria-label={
            unread > 0
              ? `Chat with the office, ${unread} new ${unread === 1 ? "reply" : "replies"}`
              : "Chat with the office"
          }
          title="Chat with the office"
        >
          <FaCommentDots />
          {unread > 0 && (
            <span className="chat-fab-badge">{unread > 9 ? "9+" : unread}</span>
          )}
        </button>
      )}

      {open && (
        <section
          className="chat-popup"
          role="dialog"
          aria-label="Chat with the office"
        >
          <header className="chat-head">
            <div className="chat-head-icon">
              <FaCommentDots />
            </div>
            <div className="chat-head-text">
              <strong>Exclusive Office</strong>
              <span>Chat with the cooperative</span>
            </div>
            <button
              type="button"
              className="chat-close"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
            >
              <FaTimes />
            </button>
          </header>

          {hours && (hours.enabled || hours.assignedToName) && (
            <div
              className={`chat-hours ${hours.enabled && !hours.open ? "closed" : ""}`}
            >
              <span
                className={`chat-dot ${
                  !hours.enabled || hours.open ? "on" : "off"
                }`}
              />
              <p>
                {hours.assignedToName
                  ? `${hours.assignedToName} is handling your chat. `
                  : ""}
                {hours.enabled
                  ? hours.open
                    ? hours.text
                    : `The office is closed now. ${hours.text} You can still leave a message.`
                  : ""}
              </p>
            </div>
          )}

          <div className="chat-list" ref={scroller}>
            {loading && (
              <div className="chat-center">
                <FaCircleNotch className="chat-spin" />
              </div>
            )}

            {loadError && (
              <div className="chat-center">
                <p>{loadError}</p>
                <button
                  type="button"
                  className="chat-retry"
                  onClick={() => {
                    setLoading(true);
                    refresh(true);
                  }}
                >
                  Try again
                </button>
              </div>
            )}

            {empty && (
              <div className="chat-welcome">
                <div className="chat-welcome-icon">
                  <FaCommentDots />
                </div>
                <h3>How can we help?</h3>
                <p>
                  Write to the cooperative office. We reply during office
                  hours, and you will get a notification when we do.
                </p>
              </div>
            )}

            {rows.map((row) => {
              const mine = row.sender === "member";
              const image = row.imageUrl || row.imageUri;
              return (
                <div
                  key={row.clientId && row.state ? row.clientId : row.id}
                  className={`chat-bubble ${mine ? "mine" : "theirs"} ${
                    row.state === "failed" ? "failed" : ""
                  }`}
                  onClick={row.state === "failed" ? () => deliver(row) : undefined}
                  role={row.state === "failed" ? "button" : undefined}
                >
                  {!mine && row.senderName && (
                    <span className="chat-sender">{row.senderName}</span>
                  )}
                  {image && (
                    <img
                      src={image}
                      alt="Attached"
                      className="chat-photo"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewing(image);
                      }}
                    />
                  )}
                  {row.text && <p className="chat-body">{row.text}</p>}
                  <span className="chat-time">
                    {row.state === "sending"
                      ? "Sending..."
                      : row.state === "failed"
                        ? "Not sent. Click to retry"
                        : clock(row.createdAt)}
                  </span>
                </div>
              );
            })}
          </div>

          {(empty || rows.length === 0) && !loading && (
            <div className="chat-topics">
              {TOPICS.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={`chat-topic ${item === topic ? "on" : ""}`}
                  aria-pressed={item === topic}
                  onClick={() => setTopic(item === topic ? "" : item)}
                >
                  {item}
                </button>
              ))}
            </div>
          )}

          {status === "closed" && (
            <p className="chat-closed">
              This conversation was closed. Send a message to open it again.
            </p>
          )}
          {notice && <p className="chat-notice">{notice}</p>}

          {photo && (
            <div className="chat-photo-chip">
              <img src={photo.url} alt="" />
              <span>Photo ready to send</span>
              <button
                type="button"
                onClick={() => setPhoto(null)}
                aria-label="Remove photo"
              >
                <FaTimesCircle />
              </button>
            </div>
          )}

          <div className="chat-composer">
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={pickPhoto}
            />
            <button
              type="button"
              className="chat-attach"
              onClick={() => fileInput.current?.click()}
              aria-label="Attach a photo"
              title="Attach a photo"
            >
              <FaPaperclip />
            </button>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type a message"
              rows={1}
              maxLength={MAX_LENGTH}
            />
            <button
              type="button"
              className="chat-send"
              onClick={send}
              disabled={!canSend}
              aria-label="Send message"
            >
              <FaPaperPlane />
            </button>
          </div>
        </section>
      )}

      {viewing && (
        <div className="chat-viewer" onClick={() => setViewing("")}>
          <img src={viewing} alt="Attached" />
          <span>Click anywhere to close</span>
        </div>
      )}
    </>
  );
}

export default ChatPopup;
