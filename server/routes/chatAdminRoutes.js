import express from "express";
import multer from "multer";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import ChatThread from "../models/ChatThread.js";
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

// PATCH /api/admin/chat/threads/:id  body: { status: "open" | "closed" }
router.patch("/threads/:id", async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid conversation." });
    const status = req.body?.status;
    if (!["open", "closed"].includes(status)) {
      return res.status(400).json({ message: "Status must be open or closed." });
    }
    const thread = await ChatThread.findByIdAndUpdate(req.params.id, { $set: { status } }, { new: true })
      .populate("user", "fullName email memberId avatarUrl")
      .lean();
    if (!thread) return res.status(404).json({ message: "Conversation not found." });

    await audit(req, status === "closed" ? "chat.close" : "chat.reopen", "ChatThread", thread._id, {
      member: thread.user?.email || "",
    });
    res.json({ thread: shapeThread(thread) });
  } catch (err) {
    console.error("Admin chat status error:", err);
    res.status(500).json({ message: "Could not update the conversation." });
  }
});

export default router;
