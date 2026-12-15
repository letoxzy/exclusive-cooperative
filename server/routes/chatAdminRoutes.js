import express from "express";
import multer from "multer";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import ChatThread from "../models/ChatThread.js";
import QuickReply from "../models/QuickReply.js";
import { requirePermission as needs } from "../middleware/adminPermission.js";
import { hasAnyPermission } from "../utils/adminPermissions.js";
import { cleanHours, describeHours, getChatHours, validTime } from "../utils/chatHours.js";
import CooperativeSetting from "../models/CooperativeSetting.js";
import User from "../models/User.js";
import { audit } from "../utils/audit.js";
import { uploadBufferToCloudinary } from "../utils/cloudinaryUpload.js";
import { sendPushNotification } from "../utils/pushNotification.js";
import {
  cleanText,
  IMAGE_TYPES,
  isId,
  loadMessages,
  MAX_IMAGE_BYTES,
  MAX_TEXT,
  postMessage,
} from "../utils/chat.js";

const router = express.Router();
router.use(protect, adminOnly, requirePermission("support.chat"));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const shapeThread = (t) => ({
  id: String(t._id),
  status: t.status,
  topic: t.topic || "",
  lastMessageAt: t.lastMessageAt,
  lastMessagePreview: t.lastMessagePreview || "",
  lastSender: t.lastSender,
  unread: t.unreadForAdmin || 0,
  handledByName: t.handledByName || "",
  assignedTo: t.assignedTo ? String(t.assignedTo) : null,
  assignedToName: t.assignedToName || "",
  member: t.user
    ? {
        id: String(t.user._id),
        fullName: t.user.fullName || "",
        email: t.user.email || "",
        memberId: t.user.memberId || "",
        avatarUrl: t.user.avatarUrl || "",
      }
    : null,
});

// GET /api/admin/chat/unread -> { unread } (conversations waiting for a reply)
router.get("/unread", async (req, res) => {
  try {
    res.json({ unread: await ChatThread.countDocuments({ unreadForAdmin: { $gt: 0 } }) });
  } catch (err) {
    console.error("Admin chat unread error:", err);
    res.status(500).json({ message: "Could not check the messages." });
  }
});

// GET /api/admin/chat/threads?status=open|closed|all&unread=1&q=
router.get("/threads", async (req, res) => {
  try {
    const status = ["open", "closed"].includes(req.query.status) ? req.query.status : "all";
    const filter = {};
    if (status !== "all") filter.status = status;
    if (req.query.unread === "1") filter.unreadForAdmin = { $gt: 0 };
    if (req.query.assigned === "me") filter.assignedTo = req.user._id;
    if (req.query.assigned === "none") filter.assignedTo = null;

    const q = String(req.query.q || "").trim().slice(0, 60);
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      const users = await User.find({ $or: [{ fullName: rx }, { email: rx }, { memberId: rx }] })
        .select("_id")
        .limit(200)
        .lean();
      filter.user = { $in: users.map((u) => u._id) };
    }

    const [threads, open, waiting] = await Promise.all([
      ChatThread.find(filter)
        .sort({ lastMessageAt: -1 })
        .limit(100)
        .populate("user", "fullName email memberId avatarUrl")
        .lean(),
      ChatThread.countDocuments({ status: "open" }),
      ChatThread.countDocuments({ unreadForAdmin: { $gt: 0 } }),
    ]);

    res.json({ threads: threads.map(shapeThread), counts: { open, waiting } });
  } catch (err) {
    console.error("Admin chat list error:", err);
    res.status(500).json({ message: "Could not load the conversations." });
  }
});

// GET /api/admin/chat/threads/:id/messages?after=ISO
// Opening a conversation marks the member's messages as read.
router.get("/threads/:id/messages", async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid conversation." });
    const thread = await ChatThread.findById(req.params.id)
      .populate("user", "fullName email memberId avatarUrl")
      .lean();
    if (!thread) return res.status(404).json({ message: "Conversation not found." });

    const messages = await loadMessages(thread._id, req.query.after);
    if (thread.unreadForAdmin > 0) {
      await ChatThread.updateOne({ _id: thread._id }, { $set: { unreadForAdmin: 0 } });
      thread.unreadForAdmin = 0;
    }
    res.json({ thread: shapeThread(thread), messages });
  } catch (err) {
    console.error("Admin chat messages error:", err);
    res.status(500).json({ message: "Could not load the messages." });
  }
});

// POST /api/admin/chat/threads/:id/messages (JSON or multipart with "image")
router.post(
  "/threads/:id/messages",
  (req, res, next) =>
    upload.single("image")(req, res, (err) => {
      if (!err) return next();
      res.status(400).json({
        message: err.code === "LIMIT_FILE_SIZE" ? "That photo is too large (5 MB maximum)." : "Could not read the photo.",
      });
    }),
  async (req, res) => {
    try {
      if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid conversation." });
      const thread = await ChatThread.findById(req.params.id);
      if (!thread) return res.status(404).json({ message: "Conversation not found." });

      const text = cleanText(req.body?.text);
      const clientId = String(req.body?.clientId || "").slice(0, 80);
      if (text.length > MAX_TEXT) {
        return res.status(400).json({ message: `Keep the reply under ${MAX_TEXT} characters.` });
      }
      if (!text && !req.file) return res.status(400).json({ message: "Type a reply or choose a photo." });
      if (req.file && !IMAGE_TYPES.has(req.file.mimetype)) {
        return res.status(400).json({ message: "Only JPG, PNG or WebP photos can be sent." });
      }

      let imageUrl = "";
      if (req.file) {
        const result = await uploadBufferToCloudinary(req.file.buffer, {
          folder: "exclusive-cooperative/chat",
          resource_type: "image",
        });
        imageUrl = result.secure_url;
      }

      const senderName = String(req.user.fullName || "Cooperative office").trim();

      // The first officer to answer an unassigned conversation takes it.
      if (!thread.assignedTo) {
        thread.assignedTo = req.user._id;
        thread.assignedToName = senderName;
        thread.assignedAt = new Date();
        await thread.save();
      }
      const { message, duplicate } = await postMessage({
        thread,
        sender: "admin",
        senderName,
        text,
        imageUrl,
        clientId,
      });

      // Tell the member. A failed push never fails the reply.
      if (!duplicate) {
        try {
          const member = await User.findById(thread.user).select("pushTokens email fullName");
          if (member) {
            await sendPushNotification(member, {
              title: "Message from the cooperative office",
              body: text ? text.slice(0, 120) : "The office sent you a photo.",
              data: { type: "chat" },
            });
          }
        } catch (pushError) {
          console.error("Chat push failed:", pushError);
        }
      }

      res.status(201).json({ message });
    } catch (err) {
      console.error("Admin chat send error:", err);
      res.status(500).json({ message: "The reply could not be sent. Please try again." });
    }
  },
);

// PATCH /api/admin/chat/threads/:id  body: { status?: "open" | "closed", assignTo?: userId | "me" | null }
router.patch("/threads/:id", async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid conversation." });
    const body = req.body || {};
    const set = {};

    if (body.status !== undefined) {
      if (!["open", "closed"].includes(body.status)) {
        return res.status(400).json({ message: "Status must be open or closed." });
      }
      set.status = body.status;
    }

    let assignAudit = null;
    if (body.assignTo !== undefined) {
      if (body.assignTo === null || body.assignTo === "") {
        Object.assign(set, { assignedTo: null, assignedToName: "", assignedAt: null });
        assignAudit = "unassigned";
      } else {
        const targetId = body.assignTo === "me" ? String(req.user._id) : String(body.assignTo);
        if (!isId(targetId)) return res.status(400).json({ message: "Choose an officer." });
        const officer = await User.findById(targetId).select("fullName role adminRole");
        if (!officer || officer.role !== "admin" || !hasAnyPermission(officer, ["support.chat"])) {
          return res.status(400).json({ message: "That person cannot handle chats." });
        }
        Object.assign(set, {
          assignedTo: officer._id,
          assignedToName: String(officer.fullName || "").trim(),
          assignedAt: new Date(),
        });
        assignAudit = officer.fullName;
      }
    }

    if (!Object.keys(set).length) return res.status(400).json({ message: "Nothing to change." });
    const status = set.status;

    const thread = await ChatThread.findByIdAndUpdate(req.params.id, { $set: set }, { new: true })
      .populate("user", "fullName email memberId avatarUrl")
      .lean();
    if (!thread) return res.status(404).json({ message: "Conversation not found." });

    if (status) {
      await audit(req, status === "closed" ? "chat.close" : "chat.reopen", "ChatThread", thread._id, {
        member: thread.user?.email || "",
      });
    }
    if (assignAudit) {
      await audit(req, "chat.assign", "ChatThread", thread._id, {
        member: thread.user?.email || "",
        to: assignAudit,
      });
    }
    res.json({ thread: shapeThread(thread) });
  } catch (err) {
    console.error("Admin chat status error:", err);
    res.status(500).json({ message: "Could not update the conversation." });
  }
});

// GET /api/admin/chat/staff -> officers who can take a conversation
router.get("/staff", async (_req, res) => {
  try {
    const admins = await User.find({ role: "admin" }).select("fullName adminRole role").lean();
    const staff = admins
      .filter((a) => hasAnyPermission(a, ["support.chat"]))
      .map((a) => ({ id: String(a._id), name: String(a.fullName || "").trim() || "Officer" }))
      .sort((a, b) => a.name.localeCompare(b.name));
    res.json({ staff });
  } catch (err) {
    console.error("Chat staff error:", err);
    res.status(500).json({ message: "Could not load the officers." });
  }
});

// ---- quick replies --------------------------------------------------------------
const DEFAULT_REPLIES = [
  { title: "Greeting", text: "Hello, thank you for contacting Exclusive Cooperative. How can we help you today?" },
  { title: "Withdrawal timing", text: "Withdrawals are normally paid within 24 hours on working days. If yours is older than that, please send us the date and amount." },
  { title: "Loan status", text: "Your loan application is being reviewed by the loan committee. We will notify you in the app as soon as there is a decision." },
  { title: "Payment not showing", text: "Please send a screenshot of your payment receipt and the date you paid. We will check it and credit your account." },
  { title: "Closing", text: "Is there anything else we can help you with? If not, we will close this chat. You can message us again any time." },
];

router.get("/quick-replies", async (_req, res) => {
  try {
    let rows = await QuickReply.find().sort({ createdAt: 1 }).lean();
    // First visit: start the office off with a few useful replies.
    if (!rows.length) {
      await QuickReply.insertMany(DEFAULT_REPLIES.map((r) => ({ ...r, createdByName: "System" })));
      rows = await QuickReply.find().sort({ createdAt: 1 }).lean();
    }
    res.json({ replies: rows.map((r) => ({ id: String(r._id), title: r.title, text: r.text })) });
  } catch (err) {
    console.error("Quick replies list error:", err);
    res.status(500).json({ message: "Could not load the quick replies." });
  }
});

router.post("/quick-replies", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const text = cleanText(req.body?.text);
    if (!title || title.length > 40) return res.status(400).json({ message: "Give the reply a short title (40 letters at most)." });
    if (!text || text.length > MAX_TEXT) return res.status(400).json({ message: `The reply must be 1 to ${MAX_TEXT} characters.` });
    if ((await QuickReply.countDocuments()) >= 40) {
      return res.status(400).json({ message: "You can keep up to 40 quick replies. Delete one first." });
    }
    const r = await QuickReply.create({ title, text, createdByName: String(req.user.fullName || "") });
    res.status(201).json({ reply: { id: String(r._id), title: r.title, text: r.text } });
  } catch (err) {
    console.error("Quick reply create error:", err);
    res.status(500).json({ message: "Could not save the reply." });
  }
});

router.patch("/quick-replies/:id", async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid reply." });
    const set = {};
    if (req.body?.title !== undefined) {
      const title = String(req.body.title).trim();
      if (!title || title.length > 40) return res.status(400).json({ message: "Give the reply a short title (40 letters at most)." });
      set.title = title;
    }
    if (req.body?.text !== undefined) {
      const text = cleanText(req.body.text);
      if (!text || text.length > MAX_TEXT) return res.status(400).json({ message: `The reply must be 1 to ${MAX_TEXT} characters.` });
      set.text = text;
    }
    const r = await QuickReply.findByIdAndUpdate(req.params.id, { $set: set }, { new: true }).lean();
    if (!r) return res.status(404).json({ message: "Reply not found." });
    res.json({ reply: { id: String(r._id), title: r.title, text: r.text } });
  } catch (err) {
    console.error("Quick reply update error:", err);
    res.status(500).json({ message: "Could not save the reply." });
  }
});

router.delete("/quick-replies/:id", async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid reply." });
    await QuickReply.deleteOne({ _id: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    console.error("Quick reply delete error:", err);
    res.status(500).json({ message: "Could not delete the reply." });
  }
});

// ---- office hours -----------------------------------------------------------------
router.get("/hours", async (_req, res) => {
  try {
    const hours = await getChatHours();
    res.json({ hours, preview: describeHours(hours) });
  } catch (err) {
    res.status(500).json({ message: "Could not load the office hours." });
  }
});

router.put("/hours", needs("settings.manage"), async (req, res) => {
  try {
    const hours = cleanHours(req.body);
    if (hours.enabled) {
      if (!hours.days.length) return res.status(400).json({ message: "Choose at least one day." });
      if (!validTime(hours.start) || !validTime(hours.end)) {
        return res.status(400).json({ message: "Enter the times like 08:00 and 17:00." });
      }
      if (hours.start >= hours.end) return res.status(400).json({ message: "Closing time must be after opening time." });
    } else {
      const current = await getChatHours();
      hours.days = current.days;
      hours.start = current.start;
      hours.end = current.end;
    }
    await CooperativeSetting.findOneAndUpdate({}, { $set: { chatHours: hours } }, { upsert: true, setDefaultsOnInsert: true });
    await audit(req, "chat.hours", "CooperativeSetting", "", hours);
    res.json({ hours, preview: describeHours(hours) });
  } catch (err) {
    console.error("Chat hours save error:", err);
    res.status(500).json({ message: "Could not save the office hours." });
  }
});

export default router;
