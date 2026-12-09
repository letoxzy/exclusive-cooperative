import mongoose from "mongoose";
import ChatThread from "../models/ChatThread.js";
import ChatMessage from "../models/ChatMessage.js";

export const MAX_TEXT = 1000;
export const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const isId = (value) => mongoose.Types.ObjectId.isValid(String(value || ""));

export const cleanText = (value) =>
  String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();

export const previewOf = (text, imageUrl) =>
  text ? text.replace(/\s+/g, " ").slice(0, 90) : imageUrl ? "Photo" : "";

export const shapeMessage = (m) => ({
  id: String(m._id),
  sender: m.sender,
  senderName: m.senderName || "",
  text: m.text || "",
  imageUrl: m.imageUrl || "",
  clientId: m.clientId || "",
  createdAt: m.createdAt,
});

/** Messages of a thread, oldest first: only the newer ones when `after` is given. */
export async function loadMessages(threadId, after) {
  const afterDate = after ? new Date(after) : null;
  if (afterDate && !Number.isNaN(afterDate.getTime())) {
    const rows = await ChatMessage.find({ thread: threadId, createdAt: { $gt: afterDate } })
      .sort({ createdAt: 1 })
      .limit(200)
      .lean();
    return rows.map(shapeMessage);
  }
  const rows = await ChatMessage.find({ thread: threadId })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  return rows.reverse().map(shapeMessage);
}

/**
 * Saves one message and updates the conversation in one step.
 * A repeated clientId (a retry after a bad network) returns the first copy
 * instead of posting twice.
 */
export async function postMessage({ thread, sender, senderName, text, imageUrl, clientId }) {
  let message;
  try {
    message = await ChatMessage.create({
      thread: thread._id,
      sender,
      senderName,
      text,
      imageUrl: imageUrl || "",
      clientId: clientId || "",
    });
  } catch (err) {
    if (err?.code === 11000 && clientId) {
      const existing = await ChatMessage.findOne({ thread: thread._id, clientId }).lean();
      if (existing) return { message: shapeMessage(existing), duplicate: true };
    }
    throw err;
  }

  const fromMember = sender === "member";
  await ChatThread.updateOne(
    { _id: thread._id },
    {
      $set: {
        lastMessageAt: message.createdAt,
        lastMessagePreview: previewOf(text, imageUrl),
        lastSender: sender,
        status: "open",
        ...(fromMember ? {} : { handledByName: senderName }),
      },
      $inc: fromMember ? { unreadForAdmin: 1 } : { unreadForMember: 1 },
    },
  );
  return { message: shapeMessage(message), duplicate: false };
}
