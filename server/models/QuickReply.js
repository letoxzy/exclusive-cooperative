import mongoose from "mongoose";

// Saved answers the office can drop into a chat reply with one tap.
const quickReplySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 40 },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true },
);

export default mongoose.models.QuickReply || mongoose.model("QuickReply", quickReplySchema);
