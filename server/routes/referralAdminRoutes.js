import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import CooperativeSetting from "../models/CooperativeSetting.js";
import ReferralReward from "../models/ReferralReward.js";
import SavingsTransaction from "../models/SavingsTransaction.js";
import User from "../models/User.js";
import { audit } from "../utils/audit.js";
import { checkReferral, cleanReferralSettings, getReferralSettings } from "../utils/referral.js";

const router = express.Router();
router.use(protect, adminOnly);

const view = requirePermission("referrals.view", "referrals.manage");
const manage = requirePermission("referrals.manage");

const STATUSES = ["waiting-approval", "waiting-contribution", "qualified", "rewarded", "not-applicable"];
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/admin/referrals/settings
router.get("/settings", view, async (req, res) => {
  try {
    res.json(await getReferralSettings());
  } catch (err) {
    console.error("Referral settings error:", err);
    res.status(500).json({ message: "Could not load the referral settings." });
  }
});

// PUT /api/admin/referrals/settings  { enabled, rewardType, savingsAmount }
router.put("/settings", manage, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.rewardType !== undefined && !["savings", "interest-free-loan"].includes(body.rewardType)) {
      return res.status(400).json({ message: "Choose a savings amount or an interest-free loan." });
    }
    const amount = Number(body.savingsAmount);
    if (body.savingsAmount !== undefined && (!Number.isFinite(amount) || amount < 0 || amount > 10000000)) {
      return res.status(400).json({ message: "Enter an amount between ₦0 and ₦10,000,000." });
    }
    const next = cleanReferralSettings({ ...(await getReferralSettings()), ...body });
    if (next.enabled && next.rewardType === "savings" && next.savingsAmount <= 0) {
      return res.status(400).json({ message: "Enter the amount to add to the member's savings, or choose the interest-free loan." });
    }
    const set = {
      "referral.enabled": next.enabled,
      "referral.rewardType": next.rewardType,
      "referral.savingsAmount": next.savingsAmount,
      "referral.updatedAt": new Date(),
      "referral.updatedByName": String(req.user.fullName || "").trim(),
    };
    await CooperativeSetting.findOneAndUpdate({}, { $set: set }, { upsert: true });
    await audit(req, "referral.settings", "CooperativeSetting", "", next);
    res.json(await getReferralSettings());
  } catch (err) {
    console.error("Referral settings save error:", err);
    res.status(500).json({ message: "Could not save the referral settings." });
  }
});

// GET /api/admin/referrals?status=&q=&page=
router.get("/", view, async (req, res) => {
  try {
    const status = STATUSES.includes(req.query.status) ? req.query.status : "";
    const q = String(req.query.q || "").trim().slice(0, 60);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = 50;

    // Every member who signed up with someone's code.
    const friends = await User.find({ referredBy: { $ne: null }, role: { $ne: "admin" } })
      .select("fullName email phone isApprovedMember referredBy createdAt")
      .sort("-createdAt")
      .lean();
    const ids = friends.map((f) => f._id);
    const referrerIds = [...new Set(friends.map((f) => String(f.referredBy)))];

    const [referrers, rewards, toppedUp] = await Promise.all([
      User.find({ _id: { $in: referrerIds } }).select("fullName email referralCode").lean(),
      ReferralReward.find({ referred: { $in: ids } }).lean(),
      SavingsTransaction.distinct("user", { user: { $in: ids }, status: "approved", source: { $ne: "manual-entry" } }),
    ]);
    const referrerById = new Map(referrers.map((r) => [String(r._id), r]));
    const rewardByFriend = new Map(rewards.map((r) => [String(r.referred), r]));
    const topped = new Set(toppedUp.map(String));

    let rows = friends.map((f) => {
      const reward = rewardByFriend.get(String(f._id));
      const referrer = referrerById.get(String(f.referredBy));
      const approved = Boolean(f.isApprovedMember);
      const contributed = topped.has(String(f._id));
      let state = "waiting-approval";
      if (reward?.status === "granted") state = "rewarded";
      else if (reward?.status === "not-applicable") state = "not-applicable";
      else if (approved && !contributed) state = "waiting-contribution";
      else if (approved && contributed) state = "qualified"; // earned, but the reward is off or still processing
      return {
        id: String(f._id),
        state,
        joinedAt: f.createdAt,
        friend: { name: f.fullName, email: f.email, phone: f.phone || "" },
        approved,
        contributed,
        referrer: referrer
          ? { id: String(referrer._id), name: referrer.fullName, email: referrer.email, code: referrer.referralCode || "" }
          : { id: "", name: "(removed member)", email: "", code: "" },
        reward: reward
          ? { type: reward.rewardType, amount: reward.amount, note: reward.note, at: reward.grantedAt }
          : null,
      };
    });

    const totals = {
      referrals: rows.length,
      rewarded: rows.filter((r) => r.state === "rewarded").length,
      waiting: rows.filter((r) => r.state === "waiting-approval" || r.state === "waiting-contribution").length,
      qualified: rows.filter((r) => r.state === "qualified").length,
      paidOut: rewards.filter((r) => r.status === "granted").reduce((sum, r) => sum + Number(r.amount || 0), 0),
    };

    if (status) rows = rows.filter((r) => r.state === status);
    if (q) {
      const re = new RegExp(escapeRe(q), "i");
      rows = rows.filter((r) => re.test(r.friend.name) || re.test(r.friend.email) || re.test(r.referrer.name) || re.test(r.referrer.code));
    }

    const total = rows.length;
    res.json({
      totals,
      total,
      page,
      pages: Math.max(Math.ceil(total / limit), 1),
      rows: rows.slice((page - 1) * limit, page * limit),
    });
  } catch (err) {
    console.error("Referral list error:", err);
    res.status(500).json({ message: "Could not load the referrals." });
  }
});

// POST /api/admin/referrals/:friendId/check  (re-run the check for one member)
router.post("/:friendId/check", manage, async (req, res) => {
  try {
    const result = await checkReferral(req.params.friendId);
    await audit(req, "referral.check", "User", req.params.friendId, { result });
    res.json({ result });
  } catch (err) {
    res.status(500).json({ message: "Could not check this referral." });
  }
});

export default router;
