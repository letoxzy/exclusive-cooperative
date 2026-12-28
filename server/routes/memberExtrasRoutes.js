import express from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { protect } from "../middleware/authMiddleware.js";
import { memberOnly } from "../middleware/membershipMiddleware.js";
import Goal from "../models/Goal.js";
import ReferralReward from "../models/ReferralReward.js";
import User from "../models/User.js";
import { getReferralSettings, rewardText } from "../utils/referral.js";

/**
 * Small member features:
 *   GET/POST/PATCH/DELETE /api/goals       savings goals
 *   GET  /api/referral                     my referral code and how many joined with it
 *   PATCH /api/me-language                 preferred app language
 */
const router = express.Router();
// Guards are per route (not router.use) because this router is mounted on /api.
const guard = [protect, memberOnly];

const MAX_GOALS = 10;
const shapeGoal = (g, balance) => {
  const base = Number(g.startBalance) || 0;
  const saved = Math.max(0, Number(balance) - base);
  const percent = Math.min(100, Math.floor((saved / g.target) * 100));
  return {
    id: String(g._id),
    name: g.name,
    target: g.target,
    targetDate: g.targetDate || null,
    saved: Math.min(saved, g.target),
    percent,
    achieved: saved >= g.target,
    createdAt: g.createdAt,
  };
};

router.get("/goals", guard, async (req, res) => {
  try {
    const [goals, me] = await Promise.all([
      Goal.find({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
      User.findById(req.user._id).select("savingsBalance").lean(),
    ]);
    res.json({ goals: goals.map((g) => shapeGoal(g, me?.savingsBalance || 0)), balance: me?.savingsBalance || 0 });
  } catch (err) {
    console.error("Goals list error:", err);
    res.status(500).json({ message: "Could not load your goals." });
  }
});

function readGoalBody(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 40) return { error: "Give your goal a name (2 to 40 letters)." };
    out.name = name;
  }
  if (!partial || body.target !== undefined) {
    const target = Math.round(Number(body.target));
    if (!Number.isFinite(target) || target < 1000 || target > 1000000000) {
      return { error: "The target must be between ₦1,000 and ₦1,000,000,000." };
    }
    out.target = target;
  }
  if (body.targetDate !== undefined) {
    if (body.targetDate === null || body.targetDate === "") out.targetDate = null;
    else {
      const d = new Date(body.targetDate);
      if (Number.isNaN(d.getTime())) return { error: "That date is not valid." };
      if (d.getTime() < Date.now() - 24 * 60 * 60 * 1000) return { error: "Choose a date in the future." };
      out.targetDate = d;
    }
  }
  return { value: out };
}

router.post("/goals", guard, async (req, res) => {
  try {
    const parsed = readGoalBody(req.body || {});
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    if ((await Goal.countDocuments({ user: req.user._id })) >= MAX_GOALS) {
      return res.status(400).json({ message: `You can have up to ${MAX_GOALS} goals. Delete one first.` });
    }
    const me = await User.findById(req.user._id).select("savingsBalance").lean();
    const goal = await Goal.create({
      user: req.user._id,
      ...parsed.value,
      startBalance: Number(me?.savingsBalance) || 0,
    });
    res.status(201).json({ goal: shapeGoal(goal, me?.savingsBalance || 0) });
  } catch (err) {
    console.error("Goal create error:", err);
    res.status(500).json({ message: "Could not save your goal." });
  }
});

router.patch("/goals/:id", guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid goal." });
    const parsed = readGoalBody(req.body || {}, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const [goal, me] = await Promise.all([
      Goal.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { $set: parsed.value }, { new: true }).lean(),
      User.findById(req.user._id).select("savingsBalance").lean(),
    ]);
    if (!goal) return res.status(404).json({ message: "Goal not found." });
    res.json({ goal: shapeGoal(goal, me?.savingsBalance || 0) });
  } catch (err) {
    console.error("Goal update error:", err);
    res.status(500).json({ message: "Could not save your goal." });
  }
});

router.delete("/goals/:id", guard, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid goal." });
    await Goal.deleteOne({ _id: req.params.id, user: req.user._id });
    res.json({ ok: true });
  } catch (err) {
    console.error("Goal delete error:", err);
    res.status(500).json({ message: "Could not delete your goal." });
  }
});

// ---- referral ---------------------------------------------------------------------
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

const makeCode = () =>
  "EC" + Array.from(crypto.randomBytes(5), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");

router.get("/referral", guard, async (req, res) => {
  try {
    let me = await User.findById(req.user._id).select("referralCode");
    if (!me.referralCode) {
      for (let attempt = 0; attempt < 5 && !me.referralCode; attempt += 1) {
        try {
          const code = makeCode();
          const r = await User.updateOne({ _id: me._id, referralCode: { $exists: false } }, { $set: { referralCode: code } });
          if (r.modifiedCount) me.referralCode = code;
          else me = await User.findById(req.user._id).select("referralCode");
        } catch (e) {
          if (e?.code !== 11000) throw e; // code clash: try another
        }
      }
    }
    const joined = await User.countDocuments({ referredBy: me._id });
    const approved = await User.countDocuments({ referredBy: me._id, isApprovedMember: true });
    // Friends who already earned the reward, and what is on offer now.
    const [rewarded, settings, mine] = await Promise.all([
      ReferralReward.countDocuments({ referrer: me._id, status: "granted" }),
      getReferralSettings(),
      User.findById(me._id).select("referralFreeLoans membershipType").lean(),
    ]);
    res.json({
      code: me.referralCode || "",
      joined,
      approved,
      rewarded,
      reward: rewardText(settings),
      freeLoans: mine?.membershipType === "interest-free" ? 0 : Number(mine?.referralFreeLoans || 0),
    });
  } catch (err) {
    console.error("Referral error:", err);
    res.status(500).json({ message: "Could not load your referral code." });
  }
});

// ---- language -----------------------------------------------------------------------
router.patch("/me-language", guard, async (req, res) => {
  const language = String(req.body?.language || "");
  if (!["en", "pcm", "yo", "ha", "ig"].includes(language)) return res.status(400).json({ message: "Unknown language." });
  await User.updateOne({ _id: req.user._id }, { $set: { language } });
  res.json({ language });
});

export default router;
