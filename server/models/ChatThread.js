import mongoose from "mongoose";

// One conversation per member with the cooperative office.
const chatThreadSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    status: { type: String, enum: ["open", "closed"], default: "open", index: true },
    topic: { type: String, trim: true, maxlength: 60, default: "" },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    lastMessagePreview: { type: String, default: "" },
    lastSender: { type: String, enum: ["member", "admin"], default: "member" },
    // How many messages the other side has not opened yet.
    unreadForMember: { type: Number, default: 0, min: 0 },
    unreadForAdmin: { type: Number, default: 0, min: 0 },
    handledByName: { type: String, default: "" },
  },
  { timestamps: true },
);

export default mongoose.models.ChatThread || mongoose.model("ChatThread", chatThreadSchema);
