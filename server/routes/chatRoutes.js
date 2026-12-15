import express from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { protect } from "../middleware/authMiddleware.js";
import { memberOnly } from "../middleware/membershipMiddleware.js";
import ChatMessage from "../models/ChatMessage.js";
import ChatThread from "../models/ChatThread.js";
import { uploadBufferToCloudinary } from "../utils/cloudinaryUpload.js";
import { describeHours, getChatHours } from "../utils/chatHours.js";
import {
  cleanText,
  IMAGE_TYPES,
  loadMessages,
  MAX_IMAGE_BYTES,
  MAX_TEXT,
  postMessage,
  shapeMessage,
} from "../utils/chat.js";

const router = express.Router();

const TOPICS = new Set(["Loan help", "Payment issue", "Withdrawal", "Other"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

// A member cannot flood the office: 30 messages in 10 minutes.
const sendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user?._id || "anon"),
  message: { message: "You are sending messages too fast. Please wait a few minutes." },
});

router.use(protect, memberOnly);

// GET /api/chat/hours -> { enabled, open, text, assignedToName }
router.get("/hours", async (req, res) => {
  try {
    const [hours, thread] = await Promise.all([
      getChatHours(),
      ChatThread.findOne({ user: req.user._id }).select("assignedToName").lean(),
    ]);
    res.json({ ...describeHours(hours), assignedToName: thread?.assignedToName || "" });
  } catch (err) {
    console.error("Chat hours error:", err);
    res.json({ enabled: false, open: true, text: "", assignedToName: "" });
  }
});

// GET /api/chat/unread -> { unread }
router.get("/unread", async (req, res) => {
  try {
    const thread = await ChatThread.findOne({ user: req.user._id }).select("unreadForMember").lean();
    res.json({ unread: thread?.unreadForMember || 0 });
  } catch (err) {
    console.error("Chat unread error:", err);
    res.status(500).json({ message: "Could not check your messages." });
  }
});

// GET /api/chat?after=ISO -> { thread, messages }
// Opening the chat marks the office's replies as read.
router.get("/", async (req, res) => {
  try {
    const thread = await ChatThread.findOne({ user: req.user._id });
    if (!thread) return res.json({ thread: null, messages: [] });

    const messages = await loadMessages(thread._id, req.query.after);
    if (thread.unreadForMember > 0 && req.query.markRead !== "false") {
      await ChatThread.updateOne({ _id: thread._id }, { $set: { unreadForMember: 0 } });
    }
    res.json({ thread: { status: thread.status, topic: thread.topic }, messages });
  } catch (err) {
    console.error("Chat load error:", err);
    res.status(500).json({ message: "Could not load your messages." });
  }
});

// POST /api/chat/messages  (JSON or multipart with an optional "image")
// body: { text, topic?, clientId? }
router.post(
  "/messages",
  sendLimiter,
  (req, res, next) =>
    upload.single("image")(req, res, (err) => {
      if (!err) return next();
      const tooBig = err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({
        message: tooBig ? "That photo is too large. Please choose one under 5 MB." : "Could not read the photo.",
      });
    }),
  async (req, res) => {
    try {
      const text = cleanText(req.body?.text);
      const clientId = String(req.body?.clientId || "").slice(0, 80);
      const topic = TOPICS.has(String(req.body?.topic)) ? String(req.body.topic) : "";

      if (text.length > MAX_TEXT) {
        return res.status(400).json({ message: `Please keep your message under ${MAX_TEXT} characters.` });
      }
      if (!text && !req.file) {
        return res.status(400).json({ message: "Type a message or choose a photo." });
      }
      if (req.file && !IMAGE_TYPES.has(req.file.mimetype)) {
        return res.status(400).json({ message: "Only JPG, PNG or WebP photos can be sent." });
      }

      // One conversation per member, created on the first message.
      const thread = await ChatThread.findOneAndUpdate(
        { user: req.user._id },
        { $setOnInsert: { user: req.user._id, ...(topic ? { topic } : {}) } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      // A retry of a message that already went through must not upload again.
      if (clientId) {
        const already = await ChatMessage.findOne({ thread: thread._id, clientId }).lean();
        if (already) return res.status(200).json({ message: shapeMessage(already) });
      }

      let imageUrl = "";
      if (req.file) {
        const result = await uploadBufferToCloudinary(req.file.buffer, {
          folder: "exclusive-cooperative/chat",
          resource_type: "image",
        });
        imageUrl = result.secure_url;
      }

      const { message } = await postMessage({
        thread,
        sender: "member",
        senderName: req.user.fullName || "",
        text,
        imageUrl,
        clientId,
      });

      res.status(201).json({ message });
    } catch (err) {
      console.error("Chat send error:", err);
      res.status(500).json({ message: "Your message could not be sent. Please try again." });
    }
  },
);

export default router;
