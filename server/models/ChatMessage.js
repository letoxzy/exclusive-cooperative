import mongoose from "mongoose";

const chatMessageSchema = new mongoose.Schema(
  {
    thread: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ChatThread",
      required: true,
    },
    sender: { type: String, enum: ["member", "admin"], required: true },
    senderName: { type: String, default: "" },
    text: { type: String, default: "", maxlength: 2000 },
    imageUrl: { type: String, default: "" },
    // Sent by the app so a retry after a bad network never posts twice.
    clientId: { type: String, default: "", maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

chatMessageSchema.index({ thread: 1, createdAt: 1 });
chatMessageSchema.index(
  { thread: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $gt: "" } } },
);

export default mongoose.models.ChatMessage || mongoose.model("ChatMessage", chatMessageSchema);
