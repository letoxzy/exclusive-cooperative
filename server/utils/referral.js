import CooperativeSetting from "../models/CooperativeSetting.js";
import ReferralReward from "../models/ReferralReward.js";
import SavingsTransaction from "../models/SavingsTransaction.js";
import User from "../models/User.js";
import { postReferralReward } from "../services/ledger.js";
import { audit } from "./audit.js";
import { createNotificationAndPush } from "./createNotification.js";

/**
 * Referral rewards.
 *
 * A referral qualifies when the friend (referredBy = the referrer) is an approved
 * member AND has made a first contribution (an approved top-up, not an old paper
 * entry the office recorded). Then, once, the referrer gets what the office set:
 *   - "savings": a fixed amount added to their savings, or
 *   - "interest-free-loan": their next loan carries no interest (if they normally pay it).
 *
 * checkReferral() is safe to call as often as you like: the unique index on
 * ReferralReward.referred means a friend can only ever be rewarded once.
 */

const MAX_NAIRA = 10000000;

export const cleanReferralSettings = (raw = {}) => {
  const rewardType = raw.rewardType === "interest-free-loan" ? "interest-free-loan" : "savings";
  const n = Math.round(Number(raw.savingsAmount) * 100) / 100;
  return {
    enabled: Boolean(raw.enabled),
    rewardType,
    savingsAmount: Number.isFinite(n) && n >= 0 && n <= MAX_NAIRA ? n : 0,
  };
};

export async function getReferralSettings() {
  const doc = await CooperativeSetting.findOne().select("referral").lean();
  return {
    ...cleanReferralSettings(doc?.referral || {}),
    updatedAt: doc?.referral?.updatedAt || null,
    updatedByName: doc?.referral?.updatedByName || "",
  };
}

/** One line the member app shows ("Earn ₦500 ..."). Empty when referrals pay nothing. */
export function rewardText(s) {
  if (!s.enabled) return "";
  if (s.rewardType === "interest-free-loan") {
    return "When a friend joins, becomes a member and makes a first contribution, your next loan has no interest.";
  }
  if (s.savingsAmount > 0) {
    return `When a friend joins, becomes a member and makes a first contribution, we add ₦${s.savingsAmount.toLocaleString("en-NG")} to your savings.`;
  }
  return "";
}

const naira = (n) => `₦${Number(n).toLocaleString("en-NG")}`;

async function creditSavings(reward, referrerId, amount) {
  await User.updateOne({ _id: referrerId }, { $inc: { savingsBalance: amount } });
  try {
    await postReferralReward({ rewardId: reward._id, userId: referrerId, amount });
  } catch (err) {
    console.error("Referral ledger error:", err.message);
  }
}

export async function checkReferral(referredId) {
  try {
    const settings = await getReferralSettings();
    if (!settings.enabled) return { skipped: "off" };

    if (await ReferralReward.exists({ referred: referredId })) return { skipped: "already" };

    const friend = await User.findById(referredId).select("fullName referredBy isApprovedMember role isBlocked").lean();
    if (!friend || !friend.referredBy || !friend.isApprovedMember || friend.role === "admin") {
      return { skipped: "not-ready" };
    }
    if (String(friend.referredBy) === String(friend._id)) return { skipped: "self" };

    const topped = await SavingsTransaction.exists({
      user: friend._id,
      status: "approved",
      source: { $ne: "manual-entry" },
    });
    if (!topped) return { skipped: "no-contribution" };

    const referrer = await User.findById(friend.referredBy).select("fullName membershipType role isBlocked").lean();
    if (!referrer || referrer.role === "admin" || referrer.isBlocked) return { skipped: "referrer" };

    let reward;
    try {
      reward = await ReferralReward.create({
        referrer: referrer._id,
        referred: friend._id,
        rewardType: settings.rewardType,
        amount: 0,
        status: "processing",
      });
    } catch (err) {
      if (err?.code === 11000) return { skipped: "already" };
      throw err;
    }

    try {
      let status = "granted";
      let amount = 0;
      let note = "";
      let message = "";

      if (settings.rewardType === "interest-free-loan" && referrer.membershipType !== "interest-free") {
        await User.updateOne({ _id: referrer._id }, { $inc: { referralFreeLoans: 1 } });
        note = "Next loan interest-free";
        message = `${friend.fullName} joined with your code and made a first contribution. Your next loan has no interest.`;
      } else if (settings.savingsAmount > 0) {
        // A savings reward, or the fallback for a member who already pays no loan interest.
        amount = settings.savingsAmount;
        await creditSavings(reward, referrer._id, amount);
        note = settings.rewardType === "interest-free-loan" ? "Already interest-free, paid in savings instead" : "Added to savings";
        message = `${friend.fullName} joined with your code and made a first contribution. ${naira(amount)} has been added to your savings.`;
      } else {
        status = "not-applicable";
        note = "Referrer already pays no loan interest and no savings amount is set";
      }

      await ReferralReward.updateOne(
        { _id: reward._id },
        { $set: { status, amount, note, grantedAt: status === "granted" ? new Date() : null } }
      );

      if (status === "granted") {
        await audit(null, "referral.reward", "ReferralReward", reward._id, {
          referrer: String(referrer._id),
          referred: String(friend._id),
          rewardType: settings.rewardType,
          amount,
        });
        try {
          await createNotificationAndPush({
            user: referrer._id,
            type: amount > 0 ? "savings" : "loan",
            title: "Referral reward",
            message,
          });
        } catch (err) {
          console.error("Referral notification error:", err.message);
        }
      }
      return { status, amount };
    } catch (err) {
      // Nothing was finished: remove the marker so the next check can try again.
      await ReferralReward.deleteOne({ _id: reward._id, status: "processing" });
      throw err;
    }
  } catch (err) {
    console.error("Referral check error:", err.message);
    return { error: err.message };
  }
}
