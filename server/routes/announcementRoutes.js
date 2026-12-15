import express from "express";
import mongoose from "mongoose";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import { memberOnly } from "../middleware/membershipMiddleware.js";
import Announcement from "../models/Announcement.js";
import Loan from "../models/Loan.js";
import User from "../models/User.js";
import { audit } from "../utils/audit.js";
import { createNotificationAndPush } from "../utils/createNotification.js";

export const memberRouter = express.Router();
export const adminRouter = express.Router();

const shape = (a) => ({
  id: String(a._id),
  title: a.title,
  body: a.body,
  audience: a.audience,
  sendPush: a.sendPush,
  showBanner: a.showBanner,
  expiresAt: a.expiresAt,
  recipients: a.recipients,
  pushed: a.pushed,
  createdByName: a.createdByName || "",
  createdAt: a.createdAt,
  cancelledAt: a.cancelledAt || null,
  live: !a.cancelledAt && a.showBanner && new Date(a.expiresAt) > new Date(),
});

// ---- member: the banner on Home -----------------------------------------------
memberRouter.get("/active", protect, memberOnly, async (req, res) => {
  try {
    const filter = { cancelledAt: null, showBanner: true, expiresAt: { $gt: new Date() } };
    const candidates = await Announcement.find(filter).sort({ createdAt: -1 }).limit(5).lean();

    let borrower = null;
    for (const a of candidates) {
      if (a.audience === "borrowers") {
        if (borrower === null) {
          borrower = Boolean(
            await Loan.exists({ user: req.user._id, status: { $in: ["active", "overdue"] } }),
          );
        }
        if (!borrower) continue;
      }
      return res.json({
        announcement: { id: String(a._id), title: a.title, body: a.body, createdAt: a.createdAt, expiresAt: a.expiresAt },
      });
    }
    res.json({ announcement: null });
  } catch (err) {
    console.error("Active announcement error:", err);
    res.status(500).json({ message: "Could not load the notice." });
  }
});

// ---- admin ----------------------------------------------------------------------
adminRouter.use(protect, adminOnly, requirePermission("announcements.manage"));

adminRouter.get("/", async (_req, res) => {
  try {
    const rows = await Announcement.find().sort({ createdAt: -1 }).limit(50).lean();
    res.json({ announcements: rows.map(shape) });
  } catch (err) {
    console.error("Announcements list error:", err);
    res.status(500).json({ message: "Could not load the announcements." });
  }
});

async function audienceIds(audience) {
  if (audience === "borrowers") {
    const ids = await Loan.distinct("user", { status: { $in: ["active", "overdue"] } });
    return User.find({ _id: { $in: ids }, role: { $ne: "admin" } }).select("_id pushTokens").lean();
  }
  return User.find({ role: { $ne: "admin" }, isApprovedMember: true }).select("_id pushTokens").lean();
}

adminRouter.get("/audience", async (req, res) => {
  try {
    const audience = req.query.audience === "borrowers" ? "borrowers" : "all";
    const members = await audienceIds(audience);
    res.json({ count: members.length });
  } catch (err) {
    console.error("Announcement audience error:", err);
    res.status(500).json({ message: "Could not count the members." });
  }
});

adminRouter.post("/", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const body = String(req.body?.body || "").trim();
    const audience = req.body?.audience === "borrowers" ? "borrowers" : "all";
    const sendPush = req.body?.sendPush !== false;
    const showBanner = req.body?.showBanner !== false;
    const days = Math.min(Math.max(Number(req.body?.days) || 3, 1), 30);

    if (title.length < 3 || title.length > 80) {
      return res.status(400).json({ message: "The title must be 3 to 80 characters." });
    }
    if (body.length < 5 || body.length > 600) {
      return res.status(400).json({ message: "The message must be 5 to 600 characters." });
    }
    if (!sendPush && !showBanner) {
      return res.status(400).json({ message: "Choose a push notification, a home banner, or both." });
    }

    const announcement = await Announcement.create({
      title,
      body,
      audience,
      sendPush,
      showBanner,
      expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      createdBy: req.user._id,
      createdByName: String(req.user.fullName || "").trim(),
    });

    const members = await audienceIds(audience);
    let pushed = 0;

    // The in-app inbox entry (and the push) goes to every member in the audience,
    // a few at a time so a large membership cannot flood the server.
    if (sendPush) {
      for (let i = 0; i < members.length; i += 20) {
        const batch = members.slice(i, i + 20);
        const results = await Promise.allSettled(
          batch.map((m) =>
            createNotificationAndPush({
              user: m,
              type: "announcement",
              title,
              message: body,
              data: { announcementId: String(announcement._id) },
            }),
          ),
        );
        pushed += results.filter((r) => r.status === "fulfilled").length;
      }
    }

    announcement.recipients = members.length;
    announcement.pushed = pushed;
    await announcement.save();

    await audit(req, "announcement.create", "Announcement", announcement._id, {
      audience,
      recipients: members.length,
      sendPush,
      showBanner,
    });

    res.status(201).json({ announcement: shape(announcement) });
  } catch (err) {
    console.error("Announcement create error:", err);
    res.status(500).json({ message: "The announcement could not be sent." });
  }
});

// Takes the banner down early. (A push that was already sent cannot be recalled.)
adminRouter.delete("/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid announcement." });
    const a = await Announcement.findByIdAndUpdate(req.params.id, { $set: { cancelledAt: new Date() } }, { new: true });
    if (!a) return res.status(404).json({ message: "Announcement not found." });
    await audit(req, "announcement.cancel", "Announcement", a._id, {});
    res.json({ announcement: shape(a) });
  } catch (err) {
    console.error("Announcement cancel error:", err);
    res.status(500).json({ message: "Could not remove the banner." });
  }
});
