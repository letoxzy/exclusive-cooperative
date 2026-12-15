import mongoose from "mongoose";

// A notice from the office: pushed to members' phones and shown as a banner
// on the app's Home screen until it expires.
const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    body: { type: String, required: true, trim: true, maxlength: 600 },
    // "all" = every active member, "borrowers" = members with a running loan.
    audience: { type: String, enum: ["all", "borrowers"], default: "all" },
    sendPush: { type: Boolean, default: true },
    showBanner: { type: Boolean, default: true },
    // The banner disappears after this date (the push is sent once, at creation).
    expiresAt: { type: Date, required: true, index: true },
    recipients: { type: Number, default: 0 },
    pushed: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    createdByName: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export default mongoose.models.Announcement || mongoose.model("Announcement", announcementSchema);
