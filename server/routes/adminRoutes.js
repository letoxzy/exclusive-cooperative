import { activeFullWithdrawalGrant, grantDays, savingsOwed } from "../utils/fullWithdrawalGrant.js";
import express from "express";
import crypto from "crypto";
import multer from "multer";

import User from "../models/User.js";
import Membership from "../models/Membership.js";
import MembershipFeePayment from "../models/MembershipFeePayment.js";
import MembershipDraft from "../models/MembershipDraft.js";
import { buildMembershipRejection, rejectionMessage } from "../utils/membershipReview.js";
import {
  MAX_MEMBERSHIP_FEE,
  MEMBERSHIP_FEE_TARGET,
  MIN_MEMBERSHIP_FEE,
  getMembershipFeeSettings,
  findPaidMembershipFee,
  listFeeForRefund,
  restoreFeeAfterUnlock,
} from "../utils/membershipFee.js";
import SavingsTransaction from "../models/SavingsTransaction.js";
import Loan from "../models/Loan.js";
import LoanRepayment from "../models/LoanRepayment.js";
import Withdrawal from "../models/Withdrawal.js";
import LoanEligibility from "../models/LoanEligibility.js";
import Notification from "../models/Notification.js";
import CooperativeSetting from "../models/CooperativeSetting.js";
import {
  DividendDistribution,
  DividendEntry,
} from "../models/Dividend.js";

import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import { settleWithdrawal } from "../utils/withdrawalSettlement.js";
import { uploadBufferToCloudinary } from "../utils/cloudinaryUpload.js";
import { createNotificationAndPush } from "../utils/createNotification.js";
import { checkReferral } from "../utils/referral.js";
import { runAtomic } from "../utils/atomic.js";
import { memberDeletionBlockers, deleteMemberAccount } from "../utils/memberDeletion.js";
import AccountDeletionRequest from "../models/AccountDeletionRequest.js";
import { applyPaymentToLoan } from "../utils/loanRepaymentSettlement.js";
import { audit } from "../utils/audit.js";
import {
  getWithdrawalSettings,
  clearWithdrawalSettingsCache,
  DEFAULT_WITHDRAWABLE_PERCENT,
  MIN_WITHDRAWABLE_PERCENT,
  MAX_WITHDRAWABLE_PERCENT,
  MAX_USSD_DAILY_LIMIT,
} from "../utils/withdrawalSettings.js";
import ServiceControl from "../models/ServiceControl.js";
import {
  getAllServiceStates,
  invalidateServiceCache,
  isKnownService,
} from "../utils/serviceControls.js";
import { issueActivation } from "../utils/ussdActivation.js";
import { normalizeNgPhone } from "../sms.js";
import { makerCheckerEnabled, sameAdmin } from "../utils/fourEyes.js";
import { collectInterestRows, repaymentPortions } from "../utils/dividendBasis.js";
import { summarizeInterest, allocatePool } from "../utils/dividendMath.js";
import { buildRejection } from "../utils/kycReview.js";
import { toKobo, fromKobo, splitProportional } from "../utils/money.js";
import JournalEntry from "../models/JournalEntry.js";
import AuditLog from "../models/AuditLog.js";
import {
  postSavingsDeposit,
  postLoanDisbursement,
  postLoanRepayment,
  postDividendPayout,
  trialBalance,
} from "../services/ledger.js";
import { resetAccountSecurityLock } from "../utils/accountSecurity.js";
import { LOCKED_SAVINGS_PERCENTAGE, WITHDRAWABLE_PERCENTAGE } from "../utils/contributionRules.js";
import {
  compareIdentity,
  getVerificationDetails,
  isSandbox,
  maskValue,
  parseVerification,
} from "../services/dojahService.js";

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(
        new Error(
          "Only image files are allowed for passport photo and signature."
        )
      );
    }
  },
});

// Every route below requires a logged-in admin
router.use(protect, adminOnly);

/*
  ============================
  COOPERATIVE CONFIGURATION
  ============================
*/

const DEFAULT_COOPERATIVE_SETTINGS = {
  loanMultiplier: 2,
  repaymentAccountName: "Exclusive Cooperative Multipurpose Society Limited",
  repaymentBank: "UBA",
  repaymentAccountNumber: "0123456789",
};

async function getCooperativeSettings() {
  let settings = await CooperativeSetting.findOne();
  if (!settings) {
    settings = await CooperativeSetting.create(DEFAULT_COOPERATIVE_SETTINGS);
  }
  return settings;
}

// GET /api/admin/cooperative-settings
router.get("/cooperative-settings", async (req, res) => {
  try {
    const settings = await getCooperativeSettings();
    res.json(settings);
  } catch (err) {
    console.error("Load cooperative settings error:", err);
    res.status(500).json({
      message: "Failed to load cooperative settings.",
    });
  }
});

// PUT /api/admin/cooperative-settings
router.put("/cooperative-settings", requirePermission("settings.manage"), async (req, res) => {
  try {
    const {
      loanMultiplier,
      repaymentAccountName,
      repaymentBank,
      repaymentAccountNumber,
    } = req.body;

    const multiplier = Number(loanMultiplier);

    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 2) {
      return res.status(400).json({
        message: "Loan eligibility multiplier must be greater than 0 and cannot exceed 2×.",
      });
    }

    const accountName = String(repaymentAccountName || "").trim();
    const bank = String(repaymentBank || "").trim();
    const accountNumber = String(repaymentAccountNumber || "").trim();

    if (!accountName || !bank || !accountNumber) {
      return res.status(400).json({
        message: "Repayment account name, bank and account number are required.",
      });
    }

    if (!/^[0-9]{10}$/.test(accountNumber)) {
      return res.status(400).json({
        message: "Repayment account number must be exactly 10 digits.",
      });
    }

    const settings = await CooperativeSetting.findOneAndUpdate(
      {},
      {
        $set: {
          loanMultiplier: Math.round(multiplier * 100) / 100,
          repaymentAccountName: accountName,
          repaymentBank: bank,
          repaymentAccountNumber: accountNumber,
        },
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      },
    );

    res.json(settings);
  } catch (err) {
    console.error("Save cooperative settings error:", err);
    res.status(500).json({
      message: "Failed to save cooperative settings.",
    });
  }
});

/*
  ============================
  WITHDRAWAL LIMITS
  ============================
  The monthly withdrawal limit (a % of this month's contributions) and the
  USSD daily cap. Raising or lowering them takes effect for every member
  straight away, so each change is logged with the old and new value.
*/

function withdrawalLimitsView(limits) {
  return {
    percent: limits.percent,
    defaultPercent: DEFAULT_WITHDRAWABLE_PERCENT,
    minPercent: MIN_WITHDRAWABLE_PERCENT,
    maxPercent: MAX_WITHDRAWABLE_PERCENT,
    // null = the office has not set one (the server setting / default applies)
    ussdDailyLimit: limits.ussdDailyLimit,
    maxUssdDailyLimit: MAX_USSD_DAILY_LIMIT,
    updatedAt: limits.updatedAt,
    updatedByName: limits.updatedByName,
  };
}

// GET /api/admin/withdrawal-limits
router.get(
  "/withdrawal-limits",
  requirePermission(
    "settings.manage",
    "services.view",
    "services.manage",
    "withdrawals.view",
    "manualsavings.view",
    "manualsavings.record",
  ),
  async (req, res) => {
    try {
      res.json(withdrawalLimitsView(await getWithdrawalSettings({ fresh: true })));
    } catch (err) {
      console.error("Load withdrawal limits error:", err);
      res.status(500).json({ message: "Failed to load the withdrawal limits." });
    }
  }
);

// PATCH /api/admin/withdrawal-limits
//   { percent?: number, ussdDailyLimit?: number | null }
//   ussdDailyLimit: null = go back to the server default, 0 = no daily cap
router.patch("/withdrawal-limits", requirePermission("settings.manage"), async (req, res) => {
  try {
    const body = req.body || {};
    const hasPercent = body.percent !== undefined;
    const hasDaily = body.ussdDailyLimit !== undefined;

    if (!hasPercent && !hasDaily) {
      return res.status(400).json({ message: "Nothing to update." });
    }

    const before = await getWithdrawalSettings({ fresh: true });
    const $set = {};
    const from = {};
    const to = {};

    if (hasPercent) {
      const percent = Math.round(Number(body.percent) * 10) / 10;
      if (
        !Number.isFinite(percent) ||
        percent < MIN_WITHDRAWABLE_PERCENT ||
        percent > MAX_WITHDRAWABLE_PERCENT
      ) {
        return res.status(400).json({
          message: `Enter a withdrawal limit between ${MIN_WITHDRAWABLE_PERCENT}% and ${MAX_WITHDRAWABLE_PERCENT}%.`,
        });
      }
      $set.withdrawablePercentage = percent;
      from.percent = before.percent;
      to.percent = percent;
    }

    if (hasDaily) {
      if (body.ussdDailyLimit === null) {
        $set.ussdDailyLimit = null;
        to.ussdDailyLimit = null;
      } else {
        const daily = Math.round(Number(body.ussdDailyLimit));
        if (!Number.isFinite(daily) || daily < 0 || daily > MAX_USSD_DAILY_LIMIT) {
          return res.status(400).json({
            message: `Enter a USSD daily limit between ₦0 and ₦${MAX_USSD_DAILY_LIMIT.toLocaleString()}. Use 0 for no daily limit.`,
          });
        }
        $set.ussdDailyLimit = daily;
        to.ussdDailyLimit = daily;
      }
      from.ussdDailyLimit = before.ussdDailyLimit;
    }

    const unchanged =
      (!hasPercent || to.percent === from.percent) &&
      (!hasDaily || to.ussdDailyLimit === from.ussdDailyLimit);
    if (unchanged) {
      return res.json(withdrawalLimitsView(before));
    }

    $set.withdrawalLimitsUpdatedAt = new Date();
    $set.withdrawalLimitsUpdatedByName = String(req.user.fullName || req.user.email || "").trim();

    await getCooperativeSettings(); // make sure the settings document exists
    await CooperativeSetting.findOneAndUpdate({}, { $set });
    clearWithdrawalSettingsCache();

    await audit(req, "withdrawalLimits.update", "CooperativeSetting", "withdrawal-limits", {
      from,
      to,
    });

    res.json(withdrawalLimitsView(await getWithdrawalSettings({ fresh: true })));
  } catch (err) {
    console.error("Update withdrawal limits error:", err);
    res.status(500).json({ message: "Failed to update the withdrawal limits." });
  }
});

/*
  ============================
  MEMBERSHIP FEE SWITCH
  ============================
*/

async function membershipFeeOverview() {
  const [settings, approvedMembers, applications, totals, refunds] = await Promise.all([
    getMembershipFeeSettings(),
    User.countDocuments({ role: { $ne: "admin" }, isApprovedMember: true }),
    Membership.countDocuments(),
    MembershipFeePayment.aggregate([
      { $match: { status: "paid", needsRefund: false } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$amountPaid" } } },
    ]),
    MembershipFeePayment.find({ needsRefund: true, refundedAt: null })
      .populate("user", "fullName email")
      .select("reference amountPaid note paidAt user")
      .sort("-paidAt")
      .limit(100)
      .lean(),
  ]);

  return {
    ...settings,
    target: MEMBERSHIP_FEE_TARGET,
    minAmount: MIN_MEMBERSHIP_FEE,
    approvedMembers,
    applications,
    collectedCount: totals[0]?.count || 0,
    collectedTotal: totals[0]?.total || 0,
    refunds,
  };
}

// GET /api/admin/membership-fee
router.get(
  "/membership-fee",
  requirePermission("membership.fee", "membership.view", "membership.review"),
  async (req, res) => {
    try {
      res.json(await membershipFeeOverview());
    } catch (err) {
      console.error("Load membership fee error:", err);
      res.status(500).json({ message: "Failed to load the membership fee settings." });
    }
  }
);

// PATCH /api/admin/membership-fee   { enabled?: boolean, amount?: number }
router.patch("/membership-fee", requirePermission("membership.fee"), async (req, res) => {
  try {
    const before = await getMembershipFeeSettings();
    const { enabled, amount } = req.body || {};

    if (enabled !== undefined && typeof enabled !== "boolean") {
      return res.status(400).json({ message: "enabled must be true or false." });
    }
    if (enabled === undefined && amount === undefined) {
      return res.status(400).json({ message: "Nothing to update." });
    }

    const nextEnabled = enabled === undefined ? before.enabled : enabled;
    const nextAmount =
      amount === undefined ? before.amount : Math.round(Number(amount) * 100) / 100;

    if (
      (amount !== undefined || nextEnabled) &&
      !(nextAmount >= MIN_MEMBERSHIP_FEE && nextAmount <= MAX_MEMBERSHIP_FEE)
    ) {
      return res.status(400).json({
        message: `Enter a membership fee between ₦${MIN_MEMBERSHIP_FEE.toLocaleString()} and ₦${MAX_MEMBERSHIP_FEE.toLocaleString()}.`,
      });
    }

    await getCooperativeSettings(); // make sure the settings document exists
    await CooperativeSetting.findOneAndUpdate(
      {},
      {
        $set: {
          membershipFeeEnabled: nextEnabled,
          membershipFeeAmount: nextAmount,
          membershipFeeUpdatedAt: new Date(),
          membershipFeeUpdatedByName: String(req.user.fullName || req.user.email || "").trim(),
        },
      }
    );

    await audit(req, "membershipFee.update", "CooperativeSetting", "membership-fee", {
      from: { enabled: before.enabled, amount: before.amount },
      to: { enabled: nextEnabled, amount: nextAmount },
    });

    res.json(await membershipFeeOverview());
  } catch (err) {
    console.error("Update membership fee error:", err);
    res.status(500).json({ message: "Failed to update the membership fee." });
  }
});

// POST /api/admin/membership-fee/refunds/:reference/done
// Records that the office has refunded a listed payment (for example from the
// Paystack dashboard). No money is moved by this call.
router.post(
  "/membership-fee/refunds/:reference/done",
  requirePermission("membership.fee"),
  async (req, res) => {
    try {
      const done = await MembershipFeePayment.findOneAndUpdate(
        { reference: req.params.reference, needsRefund: true, refundedAt: null },
        {
          $set: {
            refundedAt: new Date(),
            refundedByName: String(req.user.fullName || req.user.email || "").trim(),
          },
        },
        { new: true }
      );
      if (!done) {
        return res.status(409).json({ message: "This payment is no longer waiting for a refund." });
      }
      await audit(req, "membershipFee.refunded", "MembershipFeePayment", done.reference, {
        member: String(done.user),
        amount: done.amountPaid,
      });
      res.json(await membershipFeeOverview());
    } catch (err) {
      console.error("Mark fee refunded error:", err);
      res.status(500).json({ message: "Failed to record the refund." });
    }
  }
);

// GET /api/admin/services
// Every switchable service and whether it is on or off right now.
router.get("/services", requirePermission("services.view", "services.manage"), async (req, res) => {
  try {
    invalidateServiceCache();
    res.json({ services: await getAllServiceStates({ fresh: true }) });
  } catch (err) {
    console.error("Load services error:", err);
    res.status(500).json({ message: "Failed to load services." });
  }
});

// PATCH /api/admin/services/:key   { enabled?: boolean, message?: string }
// Turns a service on or off. While it is off, members who try to use it get the
// "not available at the moment" notice, in the app, on the website and by USSD.
router.patch("/services/:key", requirePermission("services.manage"), async (req, res) => {
  try {
    const key = String(req.params.key || "");
    if (!isKnownService(key)) {
      return res.status(404).json({ message: "That service does not exist." });
    }

    const set = {};

    if (req.body?.enabled !== undefined) {
      if (typeof req.body.enabled !== "boolean") {
        return res.status(400).json({ message: "enabled must be true or false." });
      }
      set.enabled = req.body.enabled;
    }

    if (req.body?.message !== undefined) {
      const message = String(req.body.message || "").trim();
      if (message.length > 200) {
        return res.status(400).json({ message: "The message can be at most 200 characters." });
      }
      set.message = message;
    }

    if (Object.keys(set).length === 0) {
      return res.status(400).json({ message: "Nothing to update." });
    }

    set.updatedBy = req.user._id;
    set.updatedByName = String(req.user.fullName || req.user.email || "").trim();

    const before = await ServiceControl.findOne({ key }).lean();
    await ServiceControl.findOneAndUpdate(
      { key },
      { $set: set, $setOnInsert: { key } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    invalidateServiceCache();

    await audit(req, "service.update", "Service", key, {
      from: before ? { enabled: before.enabled !== false, message: before.message || "" } : { enabled: true, message: "" },
      to: { enabled: set.enabled, message: set.message },
    });

    res.json({ services: await getAllServiceStates({ fresh: true }) });
  } catch (err) {
    console.error("Update service error:", err);
    res.status(500).json({ message: "Failed to update the service." });
  }
});


/*
  ============================
  USERS
  ============================
*/

// GET /api/admin/users
router.get("/users", requirePermission("members.view"), async (req, res) => {
  try {
    // Members only. Administrator and staff accounts are not members, so they
    // are left out of the Members tab and of every count built from this list.
    const users = await User.find({ role: { $ne: "admin" } })
      .select(
        "fullName email role membershipType savingsBalance contributionFrequency shareholding withdrawalReserved avatarUrl isApprovedMember isLoanEligible mustChangePassword isBlocked blockedAt blockedBy blockReason biometricEnabled autoLockSeconds securityFailedAttempts securityLockLevel securityLockedUntil securityLockedPermanently securityLockedAt securityLockReason createdAt updatedAt"
      )
      .sort("-createdAt")
      .lean();

    // Phone numbers are stored on the Membership document rather than User.
    // Merge the phone into the admin member list so the frontend can search it.
    const userIds = users.map((member) => member._id);

    const memberships = userIds.length
      ? await Membership.find({ user: { $in: userIds } })
          .select("user phone")
          .lean()
      : [];

    const phoneByUserId = new Map(
      memberships.map((membership) => [
        String(membership.user),
        membership.phone || "",
      ])
    );

    const membersWithPhone = users.map((member) => ({
      ...member,
      phone: phoneByUserId.get(String(member._id)) || "",
    }));

    res.json(membersWithPhone);
  } catch (err) {
    console.error("Admin users fetch error:", err);

    res.status(500).json({
      message: "Failed to load members.",
    });
  }
});

/*
  ============================
  MEMBER PROFILE (side panel): view and edit everything
  ============================
*/

const PROFILE_TEXT_FIELDS = [
  "fullName", "gender", "phone", "email", "employmentStatus", "employmentOther",
  "lga", "dob", "maritalStatus", "whatsapp", "occupation", "stateOfOrigin", "address",
  "frequency", "voluntarySavings", "referralSource", "startDate", "membershipCategory",
  "kinName", "kinPhone", "kinAddress", "kinRelationship", "kinAltPhone", "kinEmail",
  "beneficiaryName", "beneficiaryPhone", "beneficiaryAddress", "beneficiaryRelationship",
  "declarationName", "declarationDate", "declarationPhone",
];
const PROFILE_CHOICES = {
  gender: ["Male", "Female"],
  maritalStatus: ["Single", "Married", "Other"],
  frequency: ["Daily", "Weekly", "Monthly"],
  voluntarySavings: ["Yes", "No", "Maybe"],
  membershipType: ["interest-bearing", "interest-free"],
  membershipCategory: ["Ordinary Member", "Associate Member", "Corporate/Institutional Member"],
  employmentStatus: ["Employed", "Self-Employed / Business Owner", "Other"],
  referralSource: ["Family/Relative", "Friend/Colleague", "Cooperative Member", "Instagram", "TikTok", "Facebook", "Other"],
  kinRelationship: ["Father", "Mother", "Friend", "Other"],
  beneficiaryRelationship: ["Father", "Mother", "Sibling", "Son", "Daughter", "Other Relative"],
};

async function memberRecordFor(userId) {
  const user = await User.findById(userId).select("-appPinHash -withdrawalPinHash -password").lean();
  if (!user) return {};
  const memberships = await Membership.find({ user: userId }).sort("-createdAt").lean();
  const membership = memberships.find((m) => m.status === "approved") || memberships[0] || null;
  return { user, membership };
}

// GET /api/admin/members/:id/profile
router.get("/members/:id/profile", requirePermission("members.view"), async (req, res) => {
  try {
    const { user, membership } = await memberRecordFor(req.params.id);
    if (!user || user.role === "admin") return res.status(404).json({ message: "Member not found." });
    res.json({ user, membership });
  } catch (err) {
    console.error("Member profile error:", err);
    res.status(500).json({ message: "Failed to load the member." });
  }
});

// PATCH /api/admin/members/:id/profile  (multipart: "data" = JSON of changed fields, "photo" = image)
router.patch(
  "/members/:id/profile",
  requirePermission("members.manage"),
  upload.single("photo"),
  async (req, res) => {
    try {
      let changes = {};
      try { changes = JSON.parse(req.body?.data || "{}"); } catch { return res.status(400).json({ message: "Invalid data." }); }

      const user = await User.findById(req.params.id);
      if (!user || user.role === "admin") return res.status(404).json({ message: "Member not found." });

      const memberships = await Membership.find({ user: user._id }).sort("-createdAt");
      const membership = memberships.find((m) => m.status === "approved") || memberships[0] || null;

      const next = {};
      for (const key of [...PROFILE_TEXT_FIELDS, "membershipType"]) {
        if (changes[key] === undefined) continue;
        const value = String(changes[key] ?? "").trim();
        if (PROFILE_CHOICES[key] && value && !PROFILE_CHOICES[key].includes(value)) {
          return res.status(400).json({ message: `"${value}" is not a valid choice for ${key}.` });
        }
        next[key] = value;
      }
      if (changes.proposedAmount !== undefined) {
        const amount = Number(changes.proposedAmount);
        if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ message: "Proposed amount must be a number." });
        next.proposedAmount = amount;
      }
      if (next.membershipType === "") delete next.membershipType;

      if ("fullName" in next && !next.fullName) return res.status(400).json({ message: "Full name cannot be empty." });
      if ("email" in next) {
        next.email = next.email.toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(next.email)) return res.status(400).json({ message: "Enter a valid email address." });
        const clash = await User.findOne({ email: next.email, _id: { $ne: user._id } }).select("_id");
        if (clash) return res.status(409).json({ message: "Another account already uses that email." });
      }
      if ("phone" in next && next.phone) {
        const normal = normalizeNgPhone(next.phone);
        if (!normal) return res.status(400).json({ message: "Enter a valid Nigerian phone number." });
        const clash = await User.findOne({ phone: { $in: [next.phone, normal] }, _id: { $ne: user._id } }).select("_id");
        if (clash) return res.status(409).json({ message: "Another account already uses that phone number." });
      }
      if ("dob" in next && next.dob && Number.isNaN(new Date(next.dob).getTime())) {
        return res.status(400).json({ message: "Enter a valid date of birth." });
      }

      let photoUrl = null;
      if (req.file) {
        const result = await uploadBufferToCloudinary(req.file.buffer, { folder: "exclusive-cooperative/membership" });
        photoUrl = result?.secure_url || null;
        if (!photoUrl) return res.status(502).json({ message: "The photo could not be uploaded. Try again." });
      }

      // Snapshot what changes, for the audit trail.
      const before = {};
      const after = {};
      const note = (key, oldValue, newValue) => {
        if (String(oldValue ?? "") !== String(newValue ?? "")) { before[key] = oldValue ?? ""; after[key] = newValue ?? ""; }
      };
      for (const [key, value] of Object.entries(next)) {
        const source = key === "membershipType" ? (membership?.membershipType || user.membershipType) : membership?.[key];
        note(key, key === "fullName" || key === "email" || key === "phone" ? (membership?.[key] ?? user[key]) : source, value);
      }
      if (photoUrl) note("photo", "(previous photo)", "(new photo)");

      // Membership document
      if (membership) {
        for (const [key, value] of Object.entries(next)) membership.set(key, value);
        if (photoUrl) membership.passportPhotoUrl = photoUrl;
        await membership.save();
      }

      // Login account
      if ("fullName" in next) user.fullName = next.fullName;
      if ("email" in next) user.email = next.email;
      if ("phone" in next) user.phone = next.phone ? normalizeNgPhone(next.phone) : undefined;
      if ("dob" in next) user.dateOfBirth = next.dob ? new Date(next.dob) : undefined;
      if ("frequency" in next && PROFILE_CHOICES.frequency.includes(next.frequency)) user.contributionFrequency = next.frequency;
      if ("membershipType" in next) user.membershipType = next.membershipType;
      if (photoUrl) user.avatarUrl = photoUrl;
      await user.save();

      if (Object.keys(after).length) {
        await audit(req, "member.profile.update", "User", user._id, { member: user.fullName, before, after });
      }

      const fresh = await memberRecordFor(user._id);
      res.json({ message: "Member updated.", ...fresh, changed: Object.keys(after) });
    } catch (err) {
      if (err?.code === 11000) return res.status(409).json({ message: "That email or phone is already in use." });
      console.error("Member profile update error:", err);
      res.status(500).json({ message: "Failed to update the member." });
    }
  }
);

/*
  ============================
  BLOCK / UNBLOCK MEMBER ACCOUNT
  ============================
*/

router.patch("/users/:id/block", requirePermission("members.manage"), async (req, res) => {
  try {
    const member = await User.findById(req.params.id);
    if (!member) return res.status(404).json({ message: "Member account not found." });
    if (member.role === "admin") return res.status(403).json({ message: "Administrator accounts cannot be blocked here." });

    const blocked = req.body?.blocked !== false;
    const reason = String(req.body?.reason || "Security review by administrator").trim();

    member.isBlocked = blocked;
    member.blockedAt = blocked ? new Date() : null;
    member.blockedBy = blocked ? req.user._id : null;
    member.blockReason = blocked ? reason : null;
    await member.save();

    const notificationTitle = blocked ? "Account Blocked" : "Account Unblocked";
    const notificationMessage = blocked
      ? `Your account has been blocked by an administrator.${reason ? ` Reason: ${reason}` : ""} Please contact the cooperative for assistance.`
      : "Your account has been unblocked by an administrator. You can sign in again.";

    try {
      await createNotificationAndPush({
        user: member._id,
        type: "security",
        title: notificationTitle,
        message: notificationMessage,
      });
    } catch (notificationError) {
      console.error("Account status notification failed:", notificationError);
    }

    return res.json({
      _id: member._id,
      fullName: member.fullName,
      email: member.email,
      isBlocked: member.isBlocked,
      blockedAt: member.blockedAt,
      blockReason: member.blockReason,
    });
  } catch (err) {
    console.error("Block/unblock member error:", err);
    return res.status(500).json({ message: "Failed to update account status." });
  }
});

// GET /api/admin/security-alerts
router.get("/security-alerts", requirePermission("members.view"), async (req, res) => {
  try {
    const alerts = await Notification.find({
      user: req.user._id,
      type: "security",
    }).sort("-createdAt").limit(50);
    res.json(alerts);
  } catch (err) {
    res.status(500).json({ message: "Failed to load security alerts." });
  }
});

/*
  ============================
  SECURITY LOCK / UNLOCK
  ============================
*/

// PATCH /api/admin/users/:id/security-unlock
// Clears an automatic permanent security lock and resets the account's
// authentication escalation. This does not change the separate manual
// isBlocked status.
router.patch("/users/:id/security-unlock", requirePermission("members.unlock"), async (req, res) => {
  try {
    const member = await User.findById(req.params.id);

    if (!member) {
      return res.status(404).json({ message: "Member account not found." });
    }

    if (member.role === "admin") {
      return res.status(403).json({
        message: "Administrator security accounts cannot be unlocked here.",
      });
    }

    if (!member.securityLockedPermanently) {
      return res.status(400).json({
        message: "This account does not have a permanent security lock.",
      });
    }

    await resetAccountSecurityLock(member);

    try {
      await createNotificationAndPush({
        user: member._id,
        type: "security",
        title: "Account Unlocked",
        message: "An administrator has unlocked your account. You can now sign in again. If you forgot your password, you can use Forgot Password.",
      });
    } catch (notificationError) {
      console.error("Security unlock notification failed:", notificationError);
    }

    return res.json({
      _id: member._id,
      fullName: member.fullName,
      email: member.email,
      isBlocked: member.isBlocked,
      securityLockedPermanently: member.securityLockedPermanently,
      securityLockLevel: member.securityLockLevel,
      securityLockedAt: member.securityLockedAt,
    });
  } catch (err) {
    console.error("Security unlock error:", err);
    return res.status(500).json({
      message: "Failed to unlock account security.",
    });
  }
});

// POST /api/admin/members/:id/ussd-activation
// Issues a one-time code so a member without a smartphone can choose their own
// USSD PIN. The code is returned ONCE here; only its hash is stored. Issuing
// one for a member who already has a PIN is an in-person PIN reset.
router.post("/members/:id/ussd-activation", requirePermission("members.ussd"), async (req, res) => {
  try {
    const member = await User.findById(req.params.id).select(
      "fullName email role isApprovedMember isBlocked"
    );

    if (!member) {
      return res.status(404).json({ message: "Member account not found." });
    }
    if (member.role === "admin") {
      return res.status(403).json({ message: "Administrator accounts cannot use USSD." });
    }
    if (!member.isApprovedMember || member.isBlocked) {
      return res.status(400).json({
        message: "Only approved, unblocked members can be activated for USSD.",
      });
    }

    const membership = await Membership.findOne({
      user: member._id,
      status: "approved",
    }).select("phone");
    const phone = normalizeNgPhone(membership?.phone);
    if (!phone) {
      return res.status(400).json({
        message:
          "This member has no valid phone number on their membership. Correct the phone number first.",
      });
    }

    const { code, expiresAt } = await issueActivation(member._id);

    await audit(req, "member.ussd_activation_issued", "User", member._id, {
      member: member.email,
      phoneEnding: phone.slice(-4),
      expiresAt,
    });

    // Tell the member, so a code they never asked for does not go unnoticed.
    try {
      await createNotificationAndPush({
        user: member._id,
        type: "security",
        title: "USSD Activation Code Issued",
        message:
          "The cooperative office issued a code for you to set up your PIN on USSD. If you did not ask for this, contact the cooperative immediately.",
      });
    } catch (notificationError) {
      console.error("USSD activation notification failed:", notificationError);
    }

    res.setHeader("Cache-Control", "no-store");
    return res.json({ code, expiresAt, phoneEnding: phone.slice(-4) });
  } catch (err) {
    console.error("USSD activation error:", err);
    return res.status(500).json({ message: "Failed to issue the activation code." });
  }
});

/*
  ============================
  DELETE MEMBER ACCOUNT
  ============================
*/

// PATCH /api/admin/users/:id/shareholding
// Updates a member's total cooperative shareholding value.
router.patch("/users/:id/shareholding", requirePermission("members.shareholding"), async (req, res) => {
  try {
    const { shareholding } = req.body;
    const value = Number(shareholding);

    if (!Number.isFinite(value) || value < 0) {
      return res.status(400).json({
        message: "Shareholding must be a valid amount of 0 or more.",
      });
    }

    const member = await User.findById(req.params.id).select("-password");

    if (!member) {
      return res.status(404).json({
        message: "Member account not found.",
      });
    }

    if (member.role === "admin") {
      return res.status(403).json({
        message: "Administrator shareholding cannot be edited here.",
      });
    }

    const previousShareholding = Number(member.shareholding || 0);

    member.shareholding = value;
    await member.save();

    await audit(req, "member.shareholding", "User", member._id, {
      member: member.email,
      from: previousShareholding,
      to: value,
    });

    // Notify the member whenever an administrator changes the recorded
    // shareholding value. Notification failure should not undo the saved
    // shareholding update.
    try {
      await createNotificationAndPush({
        user: member._id,
        type: "shareholding",
        title: "Shareholding Updated",
        message:
          `Your cooperative shareholding has been updated from ₦${previousShareholding.toLocaleString()} ` +
          `to ₦${value.toLocaleString()}.`,
        // Structured values so the mobile app can tell a real increase from
        // a reduction or an unchanged save, without reading the message text.
        data: {
          kind: value > previousShareholding ? "shareholding-increase" : "shareholding-change",
          previous: previousShareholding,
          current: value,
        },
      });
    } catch (notificationError) {
      console.error(
        "Shareholding updated but member notification failed:",
        notificationError,
      );
    }

    return res.json(member);
  } catch (err) {
    console.error("Update member shareholding error:", err);

    return res.status(500).json({
      message: "Failed to update member shareholding.",
    });
  }
});

// DELETE /api/admin/users/:id
// Removes a member login account and its linked membership record.
// Admin accounts are protected. Financial transaction history is preserved.
router.delete("/users/:id", requirePermission("members.delete"), async (req, res) => {
  try {
    const member = await User.findById(req.params.id);

    if (!member) {
      return res.status(404).json({
        message: "Member account not found.",
      });
    }

    if (member.role === "admin") {
      return res.status(403).json({
        message: "Administrator accounts cannot be deleted here.",
      });
    }

    // A member who still has money or unfinished business with the
    // cooperative must be settled first. Deleting the account would orphan
    // their loans, withdrawals and records, and make their balance vanish.
    const blockers = await memberDeletionBlockers(member);
    if (blockers.length > 0) {
      return res.status(409).json({
        message:
          "This member cannot be deleted yet: " + blockers.join("; ") + ". Settle these first.",
        blockers,
      });
    }

    await audit(req, "member.delete", "User", member._id, {
      email: member.email,
      fullName: member.fullName,
      savingsBalance: Number(member.savingsBalance || 0),
      shareholding: Number(member.shareholding || 0),
    });

    await deleteMemberAccount(member._id);

    return res.json({
      message: "Member account and membership record deleted successfully.",
      deletedUserId: member._id,
    });
  } catch (err) {
    console.error("Delete member account error:", err);

    return res.status(500).json({
      message: "Failed to delete member account.",
    });
  }
});

/*
  ============================
  ACCOUNT DELETION REQUESTS
  ============================
*/

// GET /api/admin/deletion-requests?status=pending
// Requests from the app and from the public "delete my account" web page.
router.get("/deletion-requests", requirePermission("deletions.manage"), async (req, res) => {
  try {
    const filter = req.query.status ? { status: String(req.query.status) } : {};
    const requests = await AccountDeletionRequest.find(filter)
      .populate("user", "fullName email savingsBalance role")
      .populate("handledBy", "fullName")
      .sort("-createdAt")
      .limit(200)
      .lean();

    // For pending requests, show what (if anything) still blocks deletion now.
    for (const request of requests) {
      request.currentBlockers = [];
      if (request.status === "pending" && request.user?._id) {
        const member = await User.findById(request.user._id);
        request.currentBlockers = member ? await memberDeletionBlockers(member) : [];
        request.accountExists = Boolean(member);
        if (member) {
          request.savingsOwed = await savingsOwed(member);
          const g = activeFullWithdrawalGrant(member);
          request.fullWithdrawal = g
            ? { active: true, expiresAt: g.expiresAt, grantedAt: g.grantedAt }
            : { active: false };
        }
      } else if (request.status === "pending") {
        request.accountExists = false;
      }
    }

    res.json(requests);
  } catch (err) {
    console.error("List deletion requests error:", err);
    res.status(500).json({ message: "Could not load deletion requests." });
  }
});

// POST /api/admin/deletion-requests/:id/withdrawal-access   { action: "grant" | "revoke" }
// Lets a leaving member withdraw ALL their savings (ignores the 40% / once a
// month rule) for a limited time, through the normal withdrawal screen.
router.post("/deletion-requests/:id/withdrawal-access", requirePermission("deletions.manage"), async (req, res) => {
  try {
    const action = String(req.body?.action || "");
    if (!["grant", "revoke"].includes(action)) {
      return res.status(400).json({ message: "Invalid action. Use grant or revoke." });
    }

    const request = await AccountDeletionRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ message: "Request not found." });
    if (request.status !== "pending") {
      return res.status(400).json({ message: "This request has already been handled." });
    }
    if (!request.user) {
      return res.status(400).json({ message: "No member account is linked to this request." });
    }

    const member = await User.findById(request.user);
    if (!member) return res.status(404).json({ message: "The member account no longer exists." });
    if (member.role === "admin") {
      return res.status(403).json({ message: "Administrator accounts cannot be changed here." });
    }

    if (action === "revoke") {
      await User.updateOne(
        { _id: member._id },
        { $set: { "fullWithdrawalGrant.active": false, "fullWithdrawalGrant.expiresAt": null } }
      );
      await audit(req, "withdrawal-access.revoke", "User", member._id, {
        email: member.email,
        request: String(request._id),
      });
      return res.json({ ok: true, fullWithdrawal: { active: false } });
    }

    const owed = await savingsOwed(member);
    if (owed <= 0) {
      return res.status(409).json({ message: "This member has no savings left to withdraw." });
    }
    // A member who still owes the cooperative must settle the loan first.
    const owing = await Loan.exists({
      user: member._id,
      $or: [
        { status: { $in: ["pending", "approved", "active", "overdue", "defaulted"] } },
        { outstandingBalance: { $gt: 0 } },
      ],
    });
    if (owing) {
      return res.status(409).json({
        message: "This member has an open loan or loan application. It must be settled before savings can be withdrawn.",
      });
    }

    const days = grantDays();
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    await User.updateOne(
      { _id: member._id },
      {
        $set: {
          fullWithdrawalGrant: {
            active: true,
            grantedBy: req.user._id,
            grantedAt: new Date(),
            expiresAt,
            request: request._id,
          },
        },
      }
    );

    await audit(req, "withdrawal-access.grant", "User", member._id, {
      email: member.email,
      savingsOwed: owed,
      expiresAt,
      request: String(request._id),
    });

    try {
      await createNotificationAndPush({
        user: member._id,
        type: "withdrawal",
        title: "You can now withdraw your savings",
        message: `The cooperative has approved the withdrawal of all your savings (₦${owed.toLocaleString()}). Open Savings > Withdraw within ${days} days. After that you can delete your account.`,
      });
    } catch (notificationError) {
      console.error("Grant saved but notification failed:", notificationError.message);
    }

    return res.json({ ok: true, savingsOwed: owed, fullWithdrawal: { active: true, expiresAt } });
  } catch (err) {
    console.error("Withdrawal access error:", err);
    res.status(500).json({ message: "Could not update withdrawal access." });
  }
});

// PATCH /api/admin/deletion-requests/:id   { action: "complete" | "reject", note? }
// "complete" deletes the account (same safety checks as deleting a member).
// "reject" needs a note explaining why; the member is told.
router.patch("/deletion-requests/:id", requirePermission("deletions.manage"), async (req, res) => {
  try {
    const { action } = req.body || {};
    const note = String(req.body?.note || "").trim().slice(0, 500);

    const request = await AccountDeletionRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ message: "Request not found." });
    if (request.status !== "pending") {
      return res.status(400).json({ message: "This request has already been handled." });
    }

    if (action === "reject") {
      if (note.length < 3) {
        return res.status(400).json({ message: "Please write the reason so the member understands." });
      }

      const claimed = await AccountDeletionRequest.findOneAndUpdate(
        { _id: request._id, status: "pending" },
        { $set: { status: "rejected", handledBy: req.user._id, handledAt: new Date(), adminNote: note } },
        { new: true }
      );
      if (!claimed) return res.status(409).json({ message: "This request has already been handled." });

      if (claimed.user) {
        await User.updateOne(
          { _id: claimed.user },
          { $set: { "fullWithdrawalGrant.active": false, "fullWithdrawalGrant.expiresAt": null } }
        );
      }

      await audit(req, "deletion-request.reject", "AccountDeletionRequest", claimed._id, {
        email: claimed.email,
        note,
      });

      if (claimed.user) {
        try {
          await createNotificationAndPush({
            user: claimed.user,
            type: "membership",
            title: "Account deletion request",
            message: `The cooperative could not delete your account yet: ${note}`,
          });
        } catch (notificationError) {
          console.error("Deletion rejected but notification failed:", notificationError.message);
        }
      }
      return res.json(claimed);
    }

    if (action !== "complete") {
      return res.status(400).json({ message: "Invalid action. Use complete or reject." });
    }

    // Delete the account if one exists and nothing is outstanding.
    let deletedUser = false;
    if (request.user) {
      const member = await User.findById(request.user);
      if (member) {
        if (member.role === "admin") {
          return res.status(403).json({ message: "Administrator accounts cannot be deleted here." });
        }
        const blockers = await memberDeletionBlockers(member);
        if (blockers.length > 0) {
          return res.status(409).json({
            message: "This account cannot be deleted yet: " + blockers.join("; ") + ". Settle these first.",
            blockers,
          });
        }
        await audit(req, "member.delete", "User", member._id, {
          email: member.email,
          fullName: member.fullName,
          savingsBalance: Number(member.savingsBalance || 0),
          shareholding: Number(member.shareholding || 0),
          viaRequest: String(request._id),
        });
        await deleteMemberAccount(member._id);
        deletedUser = true;
      }
    }

    const done = await AccountDeletionRequest.findOneAndUpdate(
      { _id: request._id, status: "pending" },
      { $set: { status: "completed", handledBy: req.user._id, handledAt: new Date(), adminNote: note } },
      { new: true }
    );

    await audit(req, "deletion-request.complete", "AccountDeletionRequest", request._id, {
      email: request.email,
      accountDeleted: deletedUser,
    });

    res.json({ request: done, accountDeleted: deletedUser });
  } catch (err) {
    console.error("Process deletion request error:", err);
    res.status(500).json({ message: "Could not process this deletion request." });
  }
});

/*
  ============================
  ADD EXISTING MEMBER
  ============================
*/

// POST /api/admin/members/existing
// Creates a login account and imports the member's existing membership data.
router.post(
  "/members/existing", requirePermission("members.add"),
  upload.fields([
    { name: "passportPhoto", maxCount: 1 },
    { name: "signature", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const {
        fullName,
        gender,
        phone,
        email,
        employmentStatus,
        employmentOther,
        lga,
        dob,
        maritalStatus,
        whatsapp,
        occupation,
        stateOfOrigin,
        address,
        frequency,
        voluntarySavings,
        referralSource,
        proposedAmount,
        startDate,
        membershipCategory,
        membershipType,
        kinName,
        kinPhone,
        kinAddress,
        kinRelationship,
        kinAltPhone,
        kinEmail,
        beneficiaryName,
        beneficiaryPhone,
        beneficiaryAddress,
        beneficiaryRelationship,
        declarationName,
        declarationDate,
        declarationPhone,
      } = req.body;

      const cleanName = String(fullName || "").trim();
      const cleanEmail = String(email || "").trim().toLowerCase();

      if (!cleanName || !cleanEmail) {
        return res.status(400).json({
          message: "Full name and email are required.",
        });
      }

      if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
        return res.status(400).json({
          message: "Please provide a valid email address.",
        });
      }

      const existingUser = await User.findOne({
        email: cleanEmail,
      });

      if (existingUser) {
        return res.status(409).json({
          message: "An account with this email already exists.",
        });
      }

      const existingMembership = await Membership.findOne({
        email: cleanEmail,
      });

      if (existingMembership) {
        return res.status(409).json({
          message: "A membership record with this email already exists.",
        });
      }

      // Generate temporary password
      const temporaryPassword =
        crypto.randomBytes(12).toString("base64url").slice(0, 16) +
        "!A9";

      /*
        ============================
        IMAGE UPLOADS
        ============================
      */

      const passportFile = req.files?.passportPhoto?.[0];
      const signatureFile = req.files?.signature?.[0];

      const [passportResult, signatureResult] = await Promise.all([
        passportFile
          ? uploadBufferToCloudinary(passportFile.buffer, {
              folder: "exclusive-cooperative/membership",
            })
          : Promise.resolve(null),

        signatureFile
          ? uploadBufferToCloudinary(signatureFile.buffer, {
              folder: "exclusive-cooperative/membership",
            })
          : Promise.resolve(null),
      ]);

      const passportPhotoUrl =
        passportResult?.secure_url || null;

      const signatureUrl =
        signatureResult?.secure_url || null;

      /*
        ============================
        CREATE USER ACCOUNT
        ============================
      */

      const user = await User.create({
        fullName: cleanName,
        email: cleanEmail,
        password: temporaryPassword,
        role: "member",
        isApprovedMember: true,
        membershipType:
          membershipType === "interest-free"
            ? "interest-free"
            : "interest-bearing",
        mustChangePassword: true,
      });

      try {
        /*
          ============================
          CREATE MEMBERSHIP
          ============================
        */

        const membership = await Membership.create({
          user: user._id,

          fullName: cleanName,
          gender,
          phone,
          email: cleanEmail,
          employmentStatus,
          employmentOther,
          lga,
          dob,
          maritalStatus,
          whatsapp,
          occupation,
          stateOfOrigin,
          address,

          // IMPORTANT:
          // Save Cloudinary URLs in the membership document
          passportPhotoUrl,
          signatureUrl,

          frequency,
          voluntarySavings,
          referralSource,

          proposedAmount:
            proposedAmount === "" || proposedAmount == null
              ? undefined
              : Number(proposedAmount),

          startDate,
          membershipCategory,

          membershipType:
            membershipType === "interest-free"
              ? "interest-free"
              : "interest-bearing",

          kinName,
          kinPhone,
          kinAddress,
          kinRelationship,
          kinAltPhone,
          kinEmail,

          beneficiaryName,
          beneficiaryPhone,
          beneficiaryAddress,
          beneficiaryRelationship,

          declarationName:
            declarationName || cleanName,

          declarationDate,
          declarationPhone,

          status: "approved",
        });

        /*
          ============================
          NOTIFICATION
          ============================
        */

        await createNotificationAndPush({
          user: user._id,
          type: "membership",
          title: "Member Account Created",
          message:
            "Your cooperative account has been created from your existing membership record. Please change your temporary password after your first login.",
        });

        return res.status(201).json({
          message:
            "Existing member account created successfully.",

          temporaryPassword,

          user: {
            _id: user._id,
            fullName: user.fullName,
            email: user.email,
            role: user.role,
            isApprovedMember: user.isApprovedMember,
            membershipType: user.membershipType,
            mustChangePassword: user.mustChangePassword,
            createdAt: user.createdAt,
          },

          membership,
        });
      } catch (membershipError) {
        await User.findByIdAndDelete(user._id);
        throw membershipError;
      }
    } catch (err) {
      console.error("Add existing member error:", err);

      res.status(500).json({
        message: "Failed to create existing member account.",
      });
    }
  }
);

/*
  ============================
  SAVINGS REQUESTS
  ============================
*/

// GET /api/admin/savings-requests?status=pending
router.get("/savings-requests", requirePermission("savings.view", "savings.review"), async (req, res) => {
  try {
    const filter = req.query.status
      ? { status: req.query.status }
      : {};

    const requests = await SavingsTransaction.find(filter)
      .populate(
        "user",
        "fullName email savingsBalance"
      )
      .sort("-createdAt");

    res.json(requests);
  } catch (err) {
    console.error("List savings requests error:", err);
    res.status(500).json({
      message: "Could not load savings requests.",
    });
  }
});

// PATCH /api/admin/savings-requests/:id
router.patch(
  "/savings-requests/:id", requirePermission("savings.review"),
  async (req, res) => {
    try {
      const { action } = req.body;

      const txn = await SavingsTransaction.findById(
        req.params.id
      );

      if (!txn) {
        return res.status(404).json({
          message: "Request not found",
        });
      }

      if (txn.status !== "pending") {
        return res.status(400).json({
          message:
            "This request has already been handled",
        });
      }

      if (action === "approve") {
        const user = await User.findById(txn.user).select("_id");

        if (!user) {
          return res.status(404).json({
            message: "Member not found",
          });
        }

        const amount = Number(txn.amount || 0);
        const limits = await getWithdrawalSettings();
        const lockedAmount = Math.round(
          Number(
            txn.lockedAmount || amount * limits.lockedFraction
          ) * 100
        ) / 100;
        const withdrawalAmount = Math.round(
          Number(
            txn.withdrawalAmount || amount * limits.fraction
          ) * 100
        ) / 100;

        // Atomically flip pending -> approved first, guarded on the current
        // status, so a double-click or two admins acting on the same
        // request at once can't both pass the earlier check and credit
        // the member twice.
        // Status flip, balance credit and ledger entry commit together or
        // not at all (a crash between them used to approve a request
        // without ever crediting the member).
        const approvedTxn = await runAtomic(async (session) => {
          const opts = session ? { session } : {};
          const flipped = await SavingsTransaction.findOneAndUpdate(
            { _id: txn._id, status: "pending" },
            { $set: { status: "approved", lockedAmount, withdrawalAmount } },
            { new: true, ...opts }
          );
          if (!flipped) return null;

          // Savings Balance is the member's full accumulated contributions
          // (see withdrawalSettlement.js). Atomic $inc, never read-modify-write.
          await User.findByIdAndUpdate(
            txn.user,
            { $inc: { savingsBalance: amount } },
            opts
          );

          await postSavingsDeposit(
            {
              userId: txn.user,
              amount,
              reference: String(txn._id),
              method: txn.method || "manual",
              postedBy: req.user._id,
            },
            { session }
          );
          return flipped;
        });

        if (!approvedTxn) {
          return res.status(409).json({
            message: "This request has already been handled.",
          });
        }

        txn.status = approvedTxn.status;
        txn.lockedAmount = approvedTxn.lockedAmount;
        txn.withdrawalAmount = approvedTxn.withdrawalAmount;
        await audit(req, "savings.approve", "SavingsTransaction", txn._id, { amount });
        void checkReferral(txn.user);
      } else if (action === "reject") {
        const rejectedTxn = await SavingsTransaction.findOneAndUpdate(
          { _id: txn._id, status: "pending" },
          { $set: { status: "rejected" } },
          { new: true }
        );

        if (!rejectedTxn) {
          return res.status(409).json({
            message: "This request has already been handled.",
          });
        }

        txn.status = rejectedTxn.status;
      } else {
        return res.status(400).json({
          message: "Invalid action",
        });
      }

      const noticeLimits = await getWithdrawalSettings();
      const savingsNotification =
        action === "approve"
          ? {
              title: "Savings Payment Approved",
              message: `Your contribution of ₦${Number(
                txn.amount || 0
              ).toLocaleString()} has been approved and added to your savings balance. ₦${Number(
                txn.withdrawalAmount || 0
              ).toLocaleString()} of it (${noticeLimits.percent}%) is available to withdraw this month.`,
            }
          : {
              title: "Savings Payment Rejected",
              message: `Your savings payment of ₦${Number(
                txn.amount || 0
              ).toLocaleString()} was rejected.`,
            };

      await createNotificationAndPush({
        user: txn.user,
        type: "savings",
        ...savingsNotification,
      });

      res.json(txn);
    } catch (err) {
      console.error("Savings request approval error:", err);
      res.status(500).json({
        message: "Could not process this savings request.",
      });
    }
  }
);

/*
  ============================
  MEMBERSHIP
  ============================
*/

// GET /api/admin/membership
router.get("/membership", requirePermission("membership.review", "membership.view"), async (req, res) => {
  try {
    const apps = await Membership.find()
      .populate("user", "fullName email")
      .sort("-createdAt");

    res.json(apps);
  } catch (err) {
    console.error("List membership applications error:", err);
    res.status(500).json({
      message: "Could not load membership applications.",
    });
  }
});

// Fields an admin is allowed to edit directly.
const EDITABLE_MEMBERSHIP_FIELDS = [
  "fullName",
  "gender",
  "phone",
  "email",
  "employmentStatus",
  "employmentOther",
  "lga",
  "dob",
  "maritalStatus",
  "whatsapp",
  "occupation",
  "stateOfOrigin",
  "address",
  "frequency",
  "voluntarySavings",
  "referralSource",
  "proposedAmount",
  "startDate",
  "membershipCategory",
  "membershipType",
  "kinName",
  "kinPhone",
  "kinAddress",
  "kinRelationship",
  "kinAltPhone",
  "kinEmail",
  "beneficiaryName",
  "beneficiaryPhone",
  "beneficiaryAddress",
  "beneficiaryRelationship",
  "declarationName",
  "declarationDate",
  "declarationPhone",
];

// PATCH /api/admin/membership/:id
router.patch(
  "/membership/:id", requirePermission("membership.review"),
  async (req, res) => {
    try {
      const current = await Membership.findById(req.params.id);
      if (!current) {
        return res.status(404).json({
          message: "Application not found",
        });
      }

      const updates = {};
      let rejection = null;

      // The edit form sends the whole application back. A status it already
      // has is not a new decision: no second message to the applicant.
      if (req.body.status !== undefined && req.body.status !== current.status) {
        if (!["approved", "rejected"].includes(req.body.status)) {
          return res.status(400).json({
            message: "Invalid status",
          });
        }
        if (current.status !== "pending") {
          return res.status(409).json({
            message: `Only a pending application can be decided. This one is ${current.status}. Refresh the page.`,
          });
        }

        if (req.body.status === "rejected") {
          rejection = buildMembershipRejection(req.body);
          if (rejection.error) {
            return res.status(400).json({ message: rejection.error });
          }
          Object.assign(updates, rejection.fields, { rejectedBy: req.user._id });
        } else {
          updates.status = "approved";
        }
      }

      for (const field of EDITABLE_MEMBERSHIP_FIELDS) {
        if (req.body[field] !== undefined) {
          updates[field] = req.body[field];
        }
      }

      const change = { $set: updates };
      if (rejection) {
        change.$push = {
          rejectionHistory: {
            reason: updates.rejectionReason,
            reapplyAllowed: updates.reapplyAllowed,
            rejectedAt: updates.rejectedAt,
            rejectedByName: String(req.user.fullName || req.user.email || "").trim(),
          },
        };
      }

      // A decision only applies while the application is still pending, so two
      // admins cannot approve and reject it at the same moment.
      const app = await Membership.findOneAndUpdate(
        updates.status !== undefined
          ? { _id: req.params.id, status: "pending" }
          : { _id: req.params.id },
        change,
        { new: true }
      );

      if (!app) {
        return res.status(409).json({
          message: "Someone else has just changed this application. Refresh the page.",
        });
      }

      if (
        app.user &&
        updates.status !== undefined
      ) {
        const userUpdates = {
          isApprovedMember:
            updates.status === "approved",
        };

        if (updates.status === "approved") {
          userUpdates.membershipType =
            app.membershipType ||
            "interest-bearing";
          userUpdates.contributionFrequency =
            app.frequency ||
            "Monthly";
        }

        await User.findByIdAndUpdate(
          app.user,
          userUpdates
        );

        if (updates.status === "approved") {
          void checkReferral(app.user);
          await createNotificationAndPush({
            user: app.user,
            type: "membership",
            title: "Membership Approved",
            message:
              "Your membership application has been approved. Welcome to Exclusive Cooperative.",
          });
        }

        if (updates.status === "rejected") {
          // An old half-filled copy must not replace what was just reviewed.
          await MembershipDraft.deleteOne({ user: app.user });

          let refundListed = false;
          let feeKept = false;
          if (!app.reapplyAllowed) {
            refundListed = await listFeeForRefund(app.user);
          } else {
            feeKept = Boolean(await findPaidMembershipFee(app.user));
          }

          await audit(req, "membership.reject", "Membership", app._id, {
            member: String(app.user),
            reason: app.rejectionReason,
            reapplyAllowed: app.reapplyAllowed,
            reapplyAfter: app.reapplyAfter,
            refundListed,
          });

          try {
            await createNotificationAndPush({
              user: app.user,
              type: "membership",
              title: "Membership Application Update",
              message: rejectionMessage(app, { refundListed, feeKept }),
            });
          } catch (notificationError) {
            console.error("Membership rejected but notification failed:", notificationError.message);
          }
        }
      } else if (
        app.user &&
        app.status === "approved" &&
        updates.membershipType !== undefined
      ) {
        await User.findByIdAndUpdate(
          app.user,
          {
            membershipType:
              updates.membershipType,
          }
        );
      }

      res.json(app);
    } catch (err) {
      console.error("Process membership application error:", err);
      res.status(500).json({
        message: "Could not process this membership application.",
      });
    }
  }
);

// POST /api/admin/membership/:id/allow-reapply   { reason }
// Opens a rejected application (final, still waiting, or rejected before
// reasons existed) so the applicant can correct and resubmit it now.
router.post(
  "/membership/:id/allow-reapply", requirePermission("membership.review"),
  async (req, res) => {
    try {
      const reason = String(req.body.reason || "").trim();
      if (reason.length < 3 || reason.length > 500) {
        return res.status(400).json({
          message: "Please enter why you are allowing this applicant to apply again (3 to 500 characters).",
        });
      }

      const app = await Membership.findOneAndUpdate(
        { _id: req.params.id, status: "rejected" },
        {
          $set: {
            reapplyAllowed: true,
            reapplyAfter: null,
            reapplyUnlockedBy: req.user._id,
            reapplyUnlockedAt: new Date(),
            reapplyUnlockReason: reason,
          },
        },
        { new: true }
      );
      if (!app) {
        return res.status(409).json({
          message: "Only a rejected application can be opened for reapplying.",
        });
      }

      const feeRestored = app.user ? await restoreFeeAfterUnlock(app.user) : false;
      await audit(req, "membership.allow-reapply", "Membership", app._id, {
        member: String(app.user),
        reason,
        feeRestored,
      });

      try {
        if (app.user) {
          await createNotificationAndPush({
            user: app.user,
            type: "membership",
            title: "Membership Application Update",
            message:
              "You can now correct your membership application and resubmit it. Open the membership form.",
          });
        }
      } catch (notificationError) {
        console.error("Reapply allowed but notification failed:", notificationError.message);
      }

      res.json(app);
    } catch (err) {
      console.error("Allow membership reapply error:", err);
      res.status(500).json({ message: "Could not open this application again." });
    }
  }
);

/*
  ============================
  LOAN ELIGIBILITY APPLICATIONS
  (Full Loan Application: identity verification review)
  ============================
*/

// GET /api/admin/loan-eligibility-applications?status=pending
router.get(
  "/loan-eligibility-applications", requirePermission("loan.eligibility", "loan.eligibility.view"),
  async (req, res) => {
    try {
      const filter = req.query.status
        ? { status: req.query.status }
        : {};

      const applications =
        await LoanEligibility.find(filter)
          .populate(
            "user",
            "fullName email savingsBalance isApprovedMember"
          )
          .populate("reviewedBy", "fullName")
          .sort("-createdAt");

      res.json(applications);
    } catch (err) {
      console.error("List loan eligibility applications error:", err);
      res.status(500).json({
        message: "Could not load loan eligibility applications.",
      });
    }
  }
);

// GET /api/admin/loan-eligibility-applications/:id/verification
// Everything the administrator needs to compare: the member's cooperative
// record next to what Dojah returned (BVN record, ID document, live selfie).
// Photos are fetched live from Dojah and are never stored in MongoDB.
router.get(
  "/loan-eligibility-applications/:id/verification", requirePermission("loan.eligibility", "loan.eligibility.view"),
  async (req, res) => {
    try {
      const application = await LoanEligibility.findById(req.params.id)
        .populate("user", "fullName email savingsBalance")
        .populate("reviewedBy", "fullName");

      if (!application) {
        return res.status(404).json({
          message: "Loan eligibility application not found",
        });
      }

      const membership = application.user?._id
        ? await Membership.findOne({
            user: application.user._id,
            status: "approved",
          })
        : null;

      const details =
        typeof application.applicantDetails?.toObject === "function"
          ? application.applicantDetails.toObject()
          : { ...(application.applicantDetails || {}) };

      const member = {
        ...details,
        passportPhotoUrl: membership?.passportPhotoUrl || "",
        membershipType: membership?.membershipType || "",
        savingsBalance: application.user?.savingsBalance || 0,
      };

      let live = null;
      let liveError = "";

      if (application.verificationReference) {
        try {
          const raw = await getVerificationDetails(
            application.verificationReference
          );
          live = parseVerification(raw);
        } catch (err) {
          liveError =
            err.providerData?.message ||
            err.providerData?.error ||
            err.message ||
            "Dojah could not be reached.";
        }
      }

      const snapshot = application.verificationSnapshot
        ? application.verificationSnapshot.toObject()
        : null;

      // Prefer a fresh comparison from live Dojah data; fall back to the
      // comparison saved at submission time.
      const comparison = live
        ? compareIdentity(live, member)
        : snapshot?.comparison || null;

      res.json({
        application: {
          _id: application._id,
          status: application.status,
          providerVerificationStatus: application.providerVerificationStatus,
          bvnVerificationStatus: application.bvnVerificationStatus,
          identityMatchStatus: application.identityMatchStatus,
          faceVerificationStatus: application.faceVerificationStatus,
          verificationReference: application.verificationReference,
          bvnLast4: application.bvnLast4,
          submittedDate: application.submittedDate,
          reviewedDate: application.reviewedDate,
          reviewedBy: application.reviewedBy?.fullName || "",
          rejectionReason: application.rejectionReason,
          rejectionCategory: application.rejectionCategory || "",
          internalNote: application.internalNote || "",
          reapplyAllowed: application.reapplyAllowed !== false,
          reapplyAfter: application.reapplyAfter || null,
          reapplyUnlockReason: application.reapplyUnlockReason || "",
          reapplyUnlockedAt: application.reapplyUnlockedAt || null,
          approvedWithMismatch: application.approvedWithMismatch,
          user: {
            fullName: application.user?.fullName || "",
            email: application.user?.email || "",
          },
        },
        member,
        snapshot,
        comparison,
        sandbox: isSandbox(),
        liveError,
        live: live
          ? {
              status: live.status,
              bvn: {
                passed: live.bvn.passed,
                fullName: live.bvn.fullName,
                dob: live.bvn.dob,
                gender: live.bvn.gender,
                phone: live.bvn.phone,
                photo: live.bvn.photo,
              },
              id: {
                passed: live.id.passed,
                fullName: live.id.fullName,
                documentType: live.id.documentType,
                documentNumber: maskValue(live.id.documentNumber),
                url: live.id.url,
                backUrl: live.id.backUrl,
              },
              selfie: live.selfie,
              location: live.location,
              reportUrl: live.reportUrl,
              dashboardUrl: live.dashboardUrl,
            }
          : null,
      });
    } catch (err) {
      console.error("Load KYC verification error:", err);
      res.status(500).json({
        message: "Could not load KYC verification details.",
      });
    }
  }
);

// PATCH /api/admin/loan-eligibility-applications/:id
// { action: "approve" | "reject", rejectionReason?, confirmMismatch? }
router.patch(
  "/loan-eligibility-applications/:id", requirePermission("loan.eligibility"),
  async (req, res) => {
    try {
      const {
        action,
        rejectionReason,
        rejectionCategory,
        internalNote,
        allowReapply,
        confirmMismatch,
      } = req.body;

      const application =
        await LoanEligibility.findById(
          req.params.id
        );

      if (!application) {
        return res.status(404).json({
          message:
            "Loan eligibility application not found",
        });
      }

      // Lift a block on a rejected application (e.g. the member came to the
      // office and the problem was sorted out). Needs a written reason and is
      // audited with the admin's name.
      if (action === "allow_reapply") {
        const unlockReason = String(req.body.unlockReason || "").trim();

        if (unlockReason.length < 3 || unlockReason.length > 500) {
          return res.status(400).json({
            message: "Please enter the reason for allowing this member to reapply (3 to 500 characters).",
          });
        }

        const unlocked = await LoanEligibility.findOneAndUpdate(
          { _id: application._id, status: "rejected" },
          {
            $set: {
              reapplyAllowed: true,
              reapplyAfter: null,
              reapplyUnlockedBy: req.user._id,
              reapplyUnlockedAt: new Date(),
              reapplyUnlockReason: unlockReason,
            },
          },
          { new: true }
        );

        if (!unlocked) {
          return res.status(409).json({
            message: "Only a rejected application can be opened for reapplying.",
          });
        }

        await audit(req, "loan-eligibility.allow-reapply", "LoanEligibility", unlocked._id, {
          member: String(unlocked.user),
          category: unlocked.rejectionCategory,
          reason: unlockReason,
        });

        try {
          await createNotificationAndPush({
            user: unlocked.user,
            type: "loan-eligibility",
            title: "Full Loan Application Update",
            message: "The cooperative office has reviewed your case. You can now start a new identity verification for your Full Loan Application.",
          });
        } catch (notificationError) {
          console.error("Reapply allowed but notification failed:", notificationError.message);
        }

        const populated = await LoanEligibility.findById(application._id)
          .populate("user", "fullName email savingsBalance isApprovedMember")
          .populate("reviewedBy", "fullName");

        return res.json(populated);
      }

      if (application.status === "draft") {
        return res.status(400).json({
          message:
            "The member has not finished identity verification yet.",
        });
      }

      if (application.status !== "pending") {
        return res.status(400).json({
          message:
            "This application has already been reviewed",
        });
      }

      if (action === "reject") {
        const rejection = buildRejection({
          rejectionReason,
          rejectionCategory,
          internalNote,
          allowReapply,
        });

        if (rejection.error) {
          return res.status(400).json({ message: rejection.error });
        }

        // Only a still-pending application can be rejected. If another admin
        // approved or rejected it a moment ago, this changes nothing (409) -
        // previously the last save won, which could leave a member flagged
        // loan-eligible with a "rejected" application.
        const rejected = await LoanEligibility.findOneAndUpdate(
          { _id: application._id, status: "pending" },
          {
            $set: {
              ...rejection.fields,
              status: "rejected",
              reviewedDate: new Date(),
              reviewedBy: req.user._id,
            },
          },
          { new: true }
        );

        if (!rejected) {
          return res.status(409).json({
            message: "This application has already been reviewed.",
          });
        }

        await audit(req, "loan-eligibility.reject", "LoanEligibility", rejected._id, {
          member: String(rejected.user),
          category: rejected.rejectionCategory,
          reapplyAllowed: rejected.reapplyAllowed,
          reapplyAfter: rejected.reapplyAfter,
        });

        try {
          await createNotificationAndPush({
            user: rejected.user,
            type: "loan-eligibility",
            title: "Full Loan Application Update",
            message: rejection.memberMessage,
          });
        } catch (notificationError) {
          console.error("Eligibility rejected but notification failed:", notificationError.message);
        }

        const populated =
          await LoanEligibility.findById(
            application._id
          ).populate(
            "user",
            "fullName email savingsBalance isApprovedMember"
          );

        return res.json(populated);
      }

      if (action === "approve") {
        // Hard requirements: these come from Dojah and cannot be overridden.
        if (application.providerVerificationStatus !== "completed") {
          return res.status(400).json({
            message: "This application cannot be approved until the member's identity verification has been completed.",
          });
        }

        if (application.bvnVerificationStatus !== "verified") {
          return res.status(400).json({
            message: "This application cannot be approved until the member's BVN has been successfully verified.",
          });
        }

        if (application.faceVerificationStatus !== "verified") {
          return res.status(400).json({
            message: "This application cannot be approved until the member's liveness verification has been successfully completed.",
          });
        }

        // Soft requirement: if the automatic comparison flagged a difference
        // (or the same BVN appears on another account) the administrator must
        // explicitly confirm they reviewed it.
        const mismatch = application.identityMatchStatus !== "matched";
        const duplicateBvn = Boolean(
          application.verificationSnapshot?.duplicateBvn
        );

        if ((mismatch || duplicateBvn) && confirmMismatch !== true) {
          return res.status(409).json({
            code: "CONFIRMATION_REQUIRED",
            message:
              "The member's details do not fully match the verified identity. Review the comparison and confirm to approve anyway.",
          });
        }

        // Claim pending -> approved and flag the member loan-eligible in one
        // transaction, so it can never race with a rejection or half-apply.
        const approved = await runAtomic(async (session) => {
          const opts = session ? { session } : {};
          const doc = await LoanEligibility.findOneAndUpdate(
            { _id: application._id, status: "pending" },
            {
              $set: {
                status: "approved",
                reviewedDate: new Date(),
                reviewedBy: req.user._id,
                approvedWithMismatch: mismatch || duplicateBvn,
              },
            },
            { new: true, ...opts }
          );
          if (!doc) return null;
          await User.findByIdAndUpdate(
            application.user,
            { isLoanEligible: true },
            opts
          );
          return doc;
        });

        if (!approved) {
          return res.status(409).json({
            message: "This application has already been reviewed.",
          });
        }

        await audit(req, "loan-eligibility.approve", "LoanEligibility", approved._id, {
          member: String(approved.user),
          approvedWithMismatch: approved.approvedWithMismatch,
        });

        await createNotificationAndPush({
          user: application.user,
          type: "loan-eligibility",
          title: "Loan Eligibility Approved",
          message:
            "Your Full Loan Application has been approved. You are now eligible to apply for a loan.",
        });

        const populated =
          await LoanEligibility.findById(
            application._id
          ).populate(
            "user",
            "fullName email savingsBalance isApprovedMember"
          );

        return res.json(populated);
      }

      return res.status(400).json({
        message:
          "Invalid action. Use approve or reject.",
      });
    } catch (err) {
      console.error("Process loan eligibility application error:", err);
      res.status(500).json({
        message: "Could not process this loan eligibility application.",
      });
    }
  }
);

/*
  ============================
  LOAN REQUESTS
  ============================
*/

router.get("/loans", requirePermission("loans.view"), async (req, res) => {
  try {
    const filter = req.query.status
      ? { status: req.query.status }
      : {};

    const loans = await Loan.find(filter)
      .populate(
        "user",
        "fullName email phone savingsBalance isApprovedMember"
      )
      .sort("-createdAt");

    res.json(loans);
  } catch (err) {
    console.error("List loans error:", err);
    res.status(500).json({
      message: "Could not load loans.",
    });
  }
});

router.get(
  "/loans/:id", requirePermission("loans.view"),
  async (req, res) => {
    try {
      const loan =
        await Loan.findById(
          req.params.id
        ).populate(
          "user",
          "fullName email phone savingsBalance isApprovedMember createdAt"
        );

      if (!loan) {
        return res.status(404).json({
          message:
            "Loan application not found",
        });
      }

      res.json(loan);
    } catch (err) {
      console.error("Load loan error:", err);
      res.status(500).json({
        message: "Could not load this loan.",
      });
    }
  }
);

router.patch(
  "/loans/:id", requirePermission("loan.decide"),
  async (req, res) => {
    try {
      const {
        action,
        rejectionReason,
      } = req.body;

      const loan =
        await Loan.findById(
          req.params.id
        );

      if (!loan) {
        return res.status(404).json({
          message:
            "Loan application not found",
        });
      }

      if (loan.status !== "pending") {
        return res.status(400).json({
          message:
            "This loan application has already been reviewed",
        });
      }

      if (action === "reject") {
        loan.status = "rejected";
        loan.rejectionReason =
          rejectionReason?.trim() || "";
        loan.rejectedDate = new Date();

        await loan.save();

        // A referral reward that made this loan interest-free goes back to the member.
        if (loan.referralWaiver) {
          await User.updateOne({ _id: loan.user }, { $inc: { referralFreeLoans: 1 } });
        }

        await createNotificationAndPush({
          user: loan.user,
          type: "loan",
          title: "Loan Application Rejected",
          message:
            loan.rejectionReason
              ? `Your loan application was rejected. Reason: ${loan.rejectionReason}`
              : "Your loan application was rejected.",
        });

        const populatedLoan =
          await Loan.findById(
            loan._id
          ).populate(
            "user",
            "fullName email phone savingsBalance isApprovedMember"
          );

        return res.json(populatedLoan);
      }

      if (action === "approve") {
        const member =
          await User.findById(
            loan.user
          );

        if (!member) {
          return res.status(404).json({
            message:
              "Member associated with this loan was not found",
          });
        }

        if (!member.isApprovedMember) {
          return res.status(400).json({
            message:
              "This member is no longer an approved cooperative member",
          });
        }

        const currentSavings =
          Number(
            member.savingsBalance || 0
          );

        const currentEligibility =
          currentSavings * 2;

        if (
          loan.amount >
          currentEligibility
        ) {
          return res.status(400).json({
            message:
              `This loan can no longer be approved because the ` +
              `requested amount of ₦${loan.amount.toLocaleString()} ` +
              `is above the member's current eligibility of ` +
              `₦${currentEligibility.toLocaleString()}.`,
          });
        }

        const existingLoan =
          await Loan.findOne({
            user: loan.user,
            _id: {
              $ne: loan._id,
            },
            status: {
              $in: [
                "approved",
                "active",
              ],
            },
          });

        if (existingLoan) {
          return res.status(400).json({
            message:
              "This member already has an approved or active loan.",
          });
        }

        const totalRepayment =
          loan.totalRepayment;

        const monthlyPayment =
          Math.round(
            (totalRepayment /
              loan.termMonths) *
              100
          ) / 100;

        const schedule = [];

        const approvalDate =
          new Date();

        for (
          let i = 1;
          i <= loan.termMonths;
          i++
        ) {
          const dueDate =
            new Date(
              approvalDate
            );

          dueDate.setMonth(
            dueDate.getMonth() + i
          );

          let amountDue =
            monthlyPayment;

          if (
            i ===
            loan.termMonths
          ) {
            const previousTotal =
              schedule.reduce(
                (
                  sum,
                  installment
                ) =>
                  sum +
                  installment.amountDue,
                0
              );

            amountDue =
              Math.round(
                (totalRepayment -
                  previousTotal) *
                  100
              ) / 100;
          }

          schedule.push({
            installmentNumber:
              i,
            dueDate,
            amountDue,
            amountPaid: 0,
            paidDate: null,
            status: "pending",
          });
        }

        loan.status = "approved";
        loan.approvedBy = req.user._id;
        loan.approvedDate =
          approvalDate;
        loan.amountPaid = 0;
        // Debt starts only when the approved loan is actually disbursed.
        loan.outstandingBalance = 0;
        loan.repaymentSchedule =
          schedule;

        await loan.save();

        await createNotificationAndPush({
          user: loan.user,
          type: "loan",
          title:
            "Loan Application Approved",
          message:
            `Your loan application for ₦${Number(
              loan.amount || 0
            ).toLocaleString()} has been approved.`,
        });

        const populatedLoan =
          await Loan.findById(
            loan._id
          ).populate(
            "user",
            "fullName email phone savingsBalance isApprovedMember"
          );

        return res.json(
          populatedLoan
        );
      }

      return res.status(400).json({
        message:
          "Invalid action. Use approve or reject.",
      });
    } catch (err) {
      console.error("Process loan error:", err);
      res.status(500).json({
        message: "Could not process this loan.",
      });
    }
  }
);

router.patch(
  "/loans/:id/disburse", requirePermission("loan.disburse"),
  async (req, res) => {
    try {
      const loan =
        await Loan.findById(
          req.params.id
        );

      if (!loan) {
        return res.status(404).json({
          message:
            "Loan application not found",
        });
      }

      if (loan.status !== "approved") {
        return res.status(400).json({
          message:
            "Only approved loans can be disbursed.",
        });
      }

      const member = await User.findById(loan.user);

      if (!member) {
        return res.status(404).json({
          message: "Member associated with this loan was not found.",
        });
      }

      if (!member.isApprovedMember) {
        return res.status(400).json({
          message: "This member is no longer an approved cooperative member.",
        });
      }

      // Re-check eligibility at the moment of disbursement. This protects
      // the cooperative if the member's savings changed after approval.
      const currentSavings = Number(member.savingsBalance || 0);
      const currentEligibility = currentSavings * 2;

      if (loan.amount > currentEligibility) {
        return res.status(400).json({
          message:
            `This loan can no longer be disbursed because the requested amount of ₦${Number(
              loan.amount || 0
            ).toLocaleString()} exceeds the member's current eligibility of ₦${currentEligibility.toLocaleString()}.`,
        });
      }

      // Four-eyes: the admin who approved the loan cannot also disburse it.
      if (makerCheckerEnabled() && sameAdmin(loan.approvedBy, req.user._id)) {
        return res.status(403).json({
          message:
            "A different administrator must disburse this loan. You approved it.",
        });
      }

      // Claim approved -> active atomically so two admins (or a double
      // click) can't both disburse, and post the ledger entry in the same
      // transaction.
      const claimed = await runAtomic(async (session) => {
        const opts = session ? { session } : {};
        const doc = await Loan.findOneAndUpdate(
          { _id: loan._id, status: "approved" },
          {
            $set: {
              status: "active",
              disbursedDate: new Date(),
              disbursedBy: req.user._id,
              amountPaid: 0,
              outstandingBalance: loan.totalRepayment,
              // Loan proceeds are NOT savings: savingsBalance is untouched.
              // These counters track how much the member has taken out.
              loanFundsWithdrawn: 0,
              loanFundsReserved: 0,
            },
          },
          { new: true, ...opts }
        );
        if (!doc) return null;
        await postLoanDisbursement({ loan: doc, postedBy: req.user._id }, { session });
        return doc;
      });

      if (!claimed) {
        return res.status(409).json({
          message: "This loan has already been disbursed.",
        });
      }

      loan.status = claimed.status;
      loan.disbursedDate = claimed.disbursedDate;
      loan.amountPaid = 0;
      loan.outstandingBalance = claimed.outstandingBalance;
      loan.loanFundsWithdrawn = 0;
      loan.loanFundsReserved = 0;
      await audit(req, "loan.disburse", "Loan", loan._id, { amount: loan.amount });

      // Loan proceeds are NOT savings. Keep the member's savings balance
      // untouched; Loan.amount/outstandingBalance track the debt, while
      // loanFundsWithdrawn/loanFundsReserved track how much of the loan
      // has actually been taken out by the member.

      await createNotificationAndPush({
        user: loan.user,
        type: "loan",
        title: "Loan Disbursed",
        message:
          `Your loan of ₦${Number(
            loan.amount || 0
          ).toLocaleString()} has been disbursed to your cooperative account.`,
      });

      const populatedLoan =
        await Loan.findById(
          loan._id
        ).populate(
          "user",
          "fullName email phone savingsBalance isApprovedMember"
        );

      res.json(
        populatedLoan
      );
    } catch (err) {
      console.error("Disburse loan error:", err);
      res.status(500).json({
        message: "Could not disburse this loan.",
      });
    }
  }
);

/*
  ============================
  LOAN REPAYMENTS
  ============================
*/

router.get(
  "/loan-repayments", requirePermission("repayments.view", "repayments.review"),
  async (req, res) => {
    try {
      const filter = req.query.status
        ? {
            status:
              req.query.status,
          }
        : {};

      // ?needsRefund=true lists online payments that could not be fully
      // applied to the loan and must be refunded by the office.
      if (req.query.needsRefund === "true") filter.needsRefund = true;

      const repayments =
        await LoanRepayment.find(
          filter
        )
          .populate(
            "user",
            "fullName email"
          )
          .populate(
            "loan",
            "loanType amount outstandingBalance status"
          )
          .sort("-createdAt");

      res.json(repayments);
    } catch (err) {
      console.error("List loan repayments error:", err);
      res.status(500).json({
        message: "Could not load loan repayments.",
      });
    }
  }
);

router.patch(
  "/loan-repayments/:id", requirePermission("repayments.review"),
  async (req, res) => {
    try {
      const { action } =
        req.body;

      const repayment =
        await LoanRepayment.findById(
          req.params.id
        );

      if (!repayment) {
        return res.status(404).json({
          message:
            "Repayment request not found",
        });
      }

      if (
        repayment.status !==
        "pending"
      ) {
        return res.status(400).json({
          message:
            "This request has already been handled",
        });
      }

      if (action === "reject") {
        repayment.status =
          "rejected";

        await repayment.save();

        await createNotificationAndPush({
          user: repayment.user,
          type: "repayment",
          title:
            "Loan Repayment Rejected",
          message:
            `Your loan repayment of ₦${Number(
              repayment.amount || 0
            ).toLocaleString()} was rejected.`,
        });

        return res.json(
          repayment
        );
      }

      if (action !== "approve") {
        return res.status(400).json({
          message:
            "Invalid action",
        });
      }

      if (!(await Loan.exists({ _id: repayment.loan }))) {
        return res.status(404).json({
          message: "Loan not found",
        });
      }

      // Claim pending -> approved, apply it to the loan and post the ledger
      // entry in ONE transaction. Only the request that wins the claim
      // applies the money, so a double-click or two admins can't apply the
      // same repayment twice.
      const outcome = await runAtomic(async (session) => {
        const opts = session ? { session } : {};
        const loan = await Loan.findById(repayment.loan, null, opts);

        // Fix this repayment's principal / interest / overdue-charge split NOW
        // and store it on the record. Dividends count only this stored
        // interest, so it must never be recalculated later.
        const portions = repaymentPortions(loan, repayment.amount);

        const flipped = await LoanRepayment.findOneAndUpdate(
          { _id: repayment._id, status: "pending" },
          {
            $set: {
              status: "approved",
              approvedAt: new Date(),
              approvedBy: req.user._id,
              principalPortion: portions.principal,
              interestPortion: portions.interest,
              chargePortion: portions.charges,
            },
          },
          { new: true, ...opts }
        );
        if (!flipped) return { conflict: true };

        applyPaymentToLoan(loan, repayment.amount);

        await loan.save(opts);
        await postLoanRepayment(
          { loan, repayment: flipped, postedBy: req.user._id },
          { session }
        );
        return { loan };
      });

      if (outcome.conflict) {
        return res.status(409).json({
          message: "This request has already been handled",
        });
      }

      const loan = outcome.loan;
      repayment.status = "approved";
      await audit(req, "loan-repayment.approve", "LoanRepayment", repayment._id, {
        amount: repayment.amount,
        loan: String(loan._id),
      });

      await createNotificationAndPush({
        user: repayment.user,
        type: "repayment",
        title:
          "Loan Repayment Confirmed",
        message:
          `Your loan repayment of ₦${Number(
            repayment.amount || 0
          ).toLocaleString()} has been confirmed.`,
      });

      if (
        loan.status ===
        "completed"
      ) {
        await createNotificationAndPush({
          user: loan.user,
          type: "loan",
          title:
            "Loan Completed",
          message:
            "Your loan has been fully repaid and marked as completed.",
        });
      }

      // Repayment is a loan ledger transaction. It must NOT reduce the
      // member's savings balance unless a future, explicitly supported
      // savings-to-loan transfer is performed.

      res.json({
        repayment,
        loan,
      });
    } catch (err) {
      console.error("Process loan repayment error:", err);
      res.status(500).json({
        message: "Could not process this loan repayment.",
      });
    }
  }
);

/*
  ============================
  WITHDRAWALS
  ============================
*/

router.get(
  "/withdrawals", requirePermission("withdrawals.view"),
  async (req, res) => {
    try {
      const filter = req.query.status
        ? {
            status:
              req.query.status,
          }
        : {};

      const withdrawals =
        await Withdrawal.find(
          filter
        )
          .populate(
            "user",
            "fullName email savingsBalance withdrawalReserved"
          )
          .sort("-createdAt");

      res.json(withdrawals);
    } catch (err) {
      console.error("List withdrawals error:", err);
      res.status(500).json({
        message: "Could not load withdrawals.",
      });
    }
  }
);

router.post(
  "/withdrawals/:id/sync", requirePermission("withdrawals.sync"),
  async (req, res) => {
    try {
      const withdrawal =
        await Withdrawal.findById(
          req.params.id
        );

      if (!withdrawal) {
        return res.status(404).json({
          message:
            "Withdrawal not found",
        });
      }

      if (
        [
          "success",
          "failed",
          "reversed",
          "rejected",
        ].includes(
          withdrawal.status
        )
      ) {
        return res.json(
          withdrawal
        );
      }

      const response =
        await fetch(
          `https://api.paystack.co/transfer/verify/${encodeURIComponent(
            withdrawal.reference
          )}`,
          {
            headers: {
              Authorization:
                `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
            },
          }
        );

      const data =
        await response.json();

      if (
        !response.ok ||
        !data.status
      ) {
        return res.status(502).json({
          message:
            data.message ||
            "Could not verify the Paystack transfer.",
        });
      }

      const transfer =
        data.data;

      withdrawal.transferCode =
        transfer.transfer_code ||
        withdrawal.transferCode;

      if (
        transfer.status ===
        "success"
      ) {
        await settleWithdrawal(
          withdrawal,
          "success"
        );

        await createNotificationAndPush({
          user: withdrawal.user,
          type: "withdrawal",
          title:
            "Withdrawal Successful",
          message:
            `Your withdrawal of ₦${Number(
              withdrawal.amount || 0
            ).toLocaleString()} has been successfully processed.`,
          data: {
            withdrawalId: withdrawal._id.toString(),
            reference: withdrawal.reference,
            source: withdrawal.source,
            status: withdrawal.status,
          },
        });
      } else if (
        transfer.status ===
        "failed"
      ) {
        await settleWithdrawal(
          withdrawal,
          "failed",
          transfer.failures ||
            "Paystack marked the transfer as failed."
        );

        await createNotificationAndPush({
          user: withdrawal.user,
          type: "withdrawal",
          title:
            "Withdrawal Failed",
          message:
            `Your withdrawal of ₦${Number(
              withdrawal.amount || 0
            ).toLocaleString()} could not be completed.`,
        });
      } else if (
        transfer.status ===
        "reversed"
      ) {
        await settleWithdrawal(
          withdrawal,
          "reversed",
          "Paystack reversed the transfer."
        );

        await createNotificationAndPush({
          user: withdrawal.user,
          type: "withdrawal",
          title:
            "Withdrawal Reversed",
          message:
            `Your withdrawal of ₦${Number(
              withdrawal.amount || 0
            ).toLocaleString()} has been reversed.`,
        });
      } else {
        await withdrawal.save();
      }

      res.json(
        withdrawal
      );
    } catch (err) {
      console.error("Sync withdrawal error:", err);
      res.status(500).json({
        message: "Could not sync this withdrawal with Paystack.",
      });
    }
  }
);

/*
  ============================
  DIVIDENDS
  ============================
*/

router.get(
  "/dividends", requirePermission("dividends.view"),
  async (req, res) => {
    try {
      const distributions =
        await DividendDistribution.find()
          .sort("-createdAt")
          .lean();

      // Paid totals per distribution (the Reports tab reads paidAmount).
      const paidRows = await DividendEntry.aggregate([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: "$distribution",
            paidAmount: { $sum: "$dividendAmount" },
            paidCount: { $sum: 1 },
          },
        },
      ]);
      const paidById = new Map(paidRows.map((r) => [String(r._id), r]));

      res.json(
        distributions.map((d) => ({
          ...d,
          paidAmount: paidById.get(String(d._id))?.paidAmount || 0,
          paidCount: paidById.get(String(d._id))?.paidCount || 0,
        }))
      );
    } catch (err) {
      console.error("List dividends error:", err);
      res.status(500).json({
        message: "Could not load dividend distributions.",
      });
    }
  }
);

router.post(
  "/dividends", requirePermission("dividends.prepare"),
  async (req, res) => {
    try {
      const {
        financialYear,
        pool,
        distributionDate,
        periodStartDate,
        periodEndDate,
      } = req.body;

      const year =
        Number(financialYear);

      const poolAmount =
        Number(pool);

      if (
        !Number.isFinite(year) ||
        year <= 0
      ) {
        return res.status(400).json({
          message:
            "Enter a valid financial year.",
        });
      }

      if (
        !Number.isFinite(
          poolAmount
        ) ||
        poolAmount <= 0
      ) {
        return res.status(400).json({
          message:
            "Enter a valid dividend pool amount.",
        });
      }

      const startDate =
        periodStartDate
          ? new Date(
              periodStartDate
            )
          : null;

      const endDate =
        periodEndDate
          ? new Date(
              periodEndDate
            )
          : null;

      if (
        startDate &&
        Number.isNaN(
          startDate.getTime()
        )
      ) {
        return res.status(400).json({
          message:
            "Enter a valid dividend period start date.",
        });
      }

      if (
        endDate &&
        Number.isNaN(
          endDate.getTime()
        )
      ) {
        return res.status(400).json({
          message:
            "Enter a valid dividend period end date.",
        });
      }

      if (
        startDate &&
        endDate &&
        startDate > endDate
      ) {
        return res.status(400).json({
          message:
            "Dividend period start date must be before the end date.",
        });
      }

      const distribution =
        await DividendDistribution.create(
          {
            financialYear: year,
            pool: poolAmount,
            distributionDate:
              distributionDate || "",
            periodStartDate:
              startDate,
            periodEndDate:
              endDate,
            calculationBasis:
              "loan-interest-paid",
            status: "draft",
          }
        );

      res.status(201).json(
        distribution
      );
    } catch (err) {
      console.error("Create dividend distribution error:", err);
      res.status(500).json({
        message: "Could not create this dividend distribution.",
      });
    }
  }
);

router.get(
  "/dividends/:id", requirePermission("dividends.view"),
  async (req, res) => {
    try {
      const distribution =
        await DividendDistribution.findById(
          req.params.id
        );

      if (!distribution) {
        return res.status(404).json({
          message:
            "Dividend distribution not found",
        });
      }

      const entries =
        await DividendEntry.find({
          distribution:
            distribution._id,
        })
          .populate(
            "user",
            "fullName email membershipType"
          )
          .sort("-dividendAmount");

      res.json({
        distribution,
        entries,
      });
    } catch (err) {
      console.error("Load dividend distribution error:", err);
      res.status(500).json({
        message: "Could not load this dividend distribution.",
      });
    }
  }
);

/*
  Pays ONE dividend entry: claims pending -> paid and posts the ledger entry in
  a single transaction. Only the caller that wins the claim pays, so repeated
  clicks, concurrent pay-all runs, or a retry can never pay a member twice.
  Returns the paid entry, or null if it was not pending.
*/
async function payDividendEntry(entryId, distributionId, postedBy) {
  return runAtomic(async (session) => {
    const opts = session ? { session } : {};
    const entry = await DividendEntry.findOneAndUpdate(
      { _id: entryId, distribution: distributionId, status: "pending" },
      { $set: { status: "paid", paidDate: new Date() } },
      { new: true, ...opts }
    );
    if (!entry) return null;
    await postDividendPayout({ entry, postedBy }, { session });
    return entry;
  });
}

async function completeDistributionIfDone(distributionId) {
  const stillPending = await DividendEntry.countDocuments({
    distribution: distributionId,
    status: "pending",
  });
  if (stillPending === 0) {
    await DividendDistribution.findOneAndUpdate(
      { _id: distributionId, status: "calculated" },
      { status: "completed" }
    );
  }
}

router.post("/dividends/:id/calculate", requirePermission("dividends.prepare"), async (req, res) => {
  try {
    const distribution = await DividendDistribution.findById(req.params.id);

    if (!distribution) {
      return res.status(404).json({ message: "Dividend distribution not found" });
    }

    if (distribution.status === "completed") {
      return res.status(400).json({
        message:
          "This distribution has already been completed and can't be recalculated.",
      });
    }

    if (!distribution.periodStartDate || !distribution.periodEndDate) {
      return res.status(400).json({
        message:
          "Set the dividend calculation period before calculating dividends.",
      });
    }

    // Recalculating used to delete every entry, including ones already paid,
    // and then create fresh "pending" ones - paying those members again.
    const alreadyPaid = await DividendEntry.countDocuments({
      distribution: distribution._id,
      status: "paid",
    });
    if (alreadyPaid > 0) {
      return res.status(400).json({
        message:
          "Some dividends in this distribution have already been paid, so it can no longer be recalculated.",
      });
    }

    const periodStart = new Date(distribution.periodStartDate);
    const periodEnd = new Date(distribution.periodEndDate);
    periodEnd.setHours(23, 59, 59, 999);

    // BASIS: loan interest actually collected in the period. Only repayments
    // an administrator approved inside [start, end] count, and only the
    // interest portion of each (never principal or overdue charges).
    const rows = await collectInterestRows({ start: periodStart, end: periodEnd });

    // Only approved, interest-bearing members qualify.
    const eligibleMembers = await User.find({
      role: "member", // never an administrator or staff account
      isApprovedMember: true,
      membershipType: "interest-bearing",
    }).select("_id");
    const eligibleIds = new Set(eligibleMembers.map((m) => String(m._id)));

    const {
      members: qualifyingMembers,
      totalInterest: totalEligibleInterest,
      repaymentsCounted,
      derivedRepayments,
    } = summarizeInterest(rows, eligibleIds);

    // Largest-remainder split in kobo: the entries add up to exactly the
    // pool (independent rounding used to drift by a few naira).
    const shares = allocatePool(distribution.pool, qualifyingMembers);

    await runAtomic(async (session) => {
      const opts = session ? { session } : {};
      await DividendEntry.deleteMany(
        { distribution: distribution._id, status: "pending" },
        opts
      );

      if (totalEligibleInterest > 0) {
        await DividendEntry.insertMany(
          qualifyingMembers.map(({ user, qualifyingInterest }, i) => ({
            distribution: distribution._id,
            user,
            contribution: qualifyingInterest,
            qualifyingInterest,
            dividendAmount: fromKobo(shares[i]),
            repaymentsCounted: qualifyingMembers[i].repaymentsCounted,
            status: "pending",
          })),
          opts
        );
      }

      distribution.totalEligibleInterest = totalEligibleInterest;
      distribution.repaymentsCounted = repaymentsCounted;
      distribution.derivedRepayments = derivedRepayments;
      distribution.status = "calculated";
      distribution.calculatedDate = new Date();
      distribution.calculatedBy = req.user._id;
      // Any change to the numbers voids a previous approval.
      distribution.approvedBy = null;
      distribution.approvedAt = null;
      await distribution.save(opts);
    });

    await audit(req, "dividend.calculate", "DividendDistribution", distribution._id, {
      pool: distribution.pool,
      members: qualifyingMembers.length,
      totalInterestCollected: totalEligibleInterest,
      repaymentsCounted,
      derivedRepayments,
    });

    // The admin screen reads { distribution, entries } (same shape as pay-all).
    const entries = await DividendEntry.find({ distribution: distribution._id })
      .populate("user", "fullName email membershipType")
      .sort("-dividendAmount");

    res.json({ distribution, entries });
  } catch (err) {
    console.error("Calculate dividend distribution error:", err);
    res.status(500).json({
      message: "Could not calculate this dividend distribution.",
    });
  }
});

router.post("/dividends/:id/approve", requirePermission("dividends.approve"), async (req, res) => {
  try {
    const distribution = await DividendDistribution.findById(req.params.id);

    if (!distribution) {
      return res.status(404).json({ message: "Dividend distribution not found" });
    }

    if (distribution.status !== "calculated") {
      return res.status(400).json({
        message: "Only a calculated distribution can be approved.",
      });
    }

    // Four-eyes: whoever calculated it cannot approve it.
    if (makerCheckerEnabled() && sameAdmin(distribution.calculatedBy, req.user._id)) {
      return res.status(403).json({
        message: "A different administrator must approve this distribution. You calculated it.",
      });
    }

    const approved = await DividendDistribution.findOneAndUpdate(
      { _id: distribution._id, status: "calculated", approvedBy: null },
      { $set: { approvedBy: req.user._id, approvedAt: new Date() } },
      { new: true }
    );

    if (!approved) {
      return res.status(409).json({ message: "This distribution has already been approved." });
    }

    await audit(req, "dividend.approve", "DividendDistribution", approved._id, {
      pool: approved.pool,
      calculatedBy: String(approved.calculatedBy || ""),
    });

    res.json(approved);
  } catch (err) {
    console.error("Approve dividend distribution error:", err);
    res.status(500).json({ message: "Could not approve this distribution." });
  }
});

// GET /api/admin/dividends/:id/entries/:entryId/breakdown
// Lists every approved repayment (with its interest portion) behind one
// member's dividend figure, so the number can be checked line by line.
router.get("/dividends/:id/entries/:entryId/breakdown", requirePermission("dividends.view"), async (req, res) => {
  try {
    const distribution = await DividendDistribution.findById(req.params.id);
    const entry = distribution
      ? await DividendEntry.findOne({ _id: req.params.entryId, distribution: distribution._id })
          .populate("user", "fullName email")
      : null;

    if (!distribution || !entry) {
      return res.status(404).json({ message: "Dividend entry not found" });
    }

    const end = new Date(distribution.periodEndDate);
    end.setHours(23, 59, 59, 999);
    const rows = (
      await collectInterestRows({ start: new Date(distribution.periodStartDate), end })
    ).filter((r) => r.userId === String(entry.user._id) && r.interestKobo > 0);

    res.json({
      member: entry.user,
      period: { start: distribution.periodStartDate, end: distribution.periodEndDate },
      interestCollected: fromKobo(rows.reduce((s, r) => s + r.interestKobo, 0)),
      dividendAmount: entry.dividendAmount,
      repayments: rows.map((r) => ({
        repaymentId: r.repaymentId,
        loanId: r.loanId,
        date: r.date,
        amountPaid: r.amount,
        interestPortion: fromKobo(r.interestKobo),
        source: r.derived ? "derived" : "verified",
      })),
    });
  } catch (err) {
    console.error("Dividend breakdown error:", err);
    res.status(500).json({ message: "Could not load the breakdown." });
  }
});

router.patch("/dividends/:id/entries/:entryId", requirePermission("dividends.pay"), async (req, res) => {
  try {
    const distribution = await DividendDistribution.findById(req.params.id);

    if (!distribution) {
      return res.status(404).json({ message: "Dividend distribution not found" });
    }

    if (distribution.status !== "calculated") {
      return res.status(400).json({
        message:
          "Dividends can only be paid after the distribution is calculated, and not once it is completed.",
      });
    }

    if (makerCheckerEnabled() && !distribution.approvedBy) {
      return res.status(403).json({
        message:
          "This distribution must be approved by a second administrator before it can be paid.",
      });
    }

    const paid = await payDividendEntry(
      req.params.entryId,
      distribution._id,
      req.user._id
    );

    if (!paid) {
      const exists = await DividendEntry.exists({
        _id: req.params.entryId,
        distribution: distribution._id,
      });
      return res.status(exists ? 409 : 404).json({
        message: exists
          ? "This dividend has already been paid."
          : "Dividend entry not found",
      });
    }

    try {
      await createNotificationAndPush({
        user: paid.user,
        type: "dividend",
        title: "Dividend Paid",
        message: `Your dividend of ₦${Number(paid.dividendAmount || 0).toLocaleString()} has been paid.`,
        data: {
          kind: "dividend-paid",
          amount: Number(paid.dividendAmount || 0),
          entryId: String(paid._id),
        },
      });
    } catch (err) {
      console.error("Dividend notification error:", err.message);
    }

    await completeDistributionIfDone(distribution._id);
    await audit(req, "dividend.pay-entry", "DividendEntry", paid._id, {
      amount: paid.dividendAmount,
    });

    const populated = await DividendEntry.findById(paid._id).populate(
      "user",
      "fullName email membershipType"
    );
    res.json(populated);
  } catch (err) {
    console.error("Update dividend entry error:", err);
    res.status(500).json({ message: "Could not update this dividend entry." });
  }
});

router.patch("/dividends/:id/pay-all", requirePermission("dividends.pay"), async (req, res) => {
  try {
    const distribution = await DividendDistribution.findById(req.params.id);

    if (!distribution) {
      return res.status(404).json({ message: "Dividend distribution not found" });
    }

    if (distribution.status !== "calculated") {
      return res.status(400).json({
        message:
          "Dividends can only be paid after the distribution is calculated, and not once it is completed.",
      });
    }

    if (makerCheckerEnabled() && !distribution.approvedBy) {
      return res.status(403).json({
        message:
          "This distribution must be approved by a second administrator before it can be paid.",
      });
    }

    const pendingEntries = await DividendEntry.find({
      distribution: distribution._id,
      status: "pending",
    }).select("_id");

    if (pendingEntries.length === 0) {
      return res.status(400).json({ message: "There are no pending dividends to pay." });
    }

    // Each entry is claimed and ledgered atomically on its own. If something
    // fails midway, the ones already paid stay paid and the rest can simply
    // be retried - nobody is paid twice.
    const paidEntries = [];
    for (const { _id } of pendingEntries) {
      const paid = await payDividendEntry(_id, distribution._id, req.user._id);
      if (paid) paidEntries.push(paid);
    }

    await Promise.all(
      paidEntries.map((entry) =>
        createNotificationAndPush({
          user: entry.user,
          type: "dividend",
          title: "Dividend Paid",
          message: `Your dividend of ₦${Number(entry.dividendAmount || 0).toLocaleString()} has been paid.`,
          data: {
            kind: "dividend-paid",
            amount: Number(entry.dividendAmount || 0),
            entryId: String(entry._id),
          },
        }).catch((err) => console.error("Dividend notification error:", err.message))
      )
    );

    await completeDistributionIfDone(distribution._id);
    await audit(req, "dividend.pay-all", "DividendDistribution", distribution._id, {
      paid: paidEntries.length,
      total: paidEntries.reduce((s, e) => s + Number(e.dividendAmount || 0), 0),
    });

    const fresh = await DividendDistribution.findById(distribution._id);
    const entries = await DividendEntry.find({ distribution: distribution._id })
      .populate("user", "fullName email membershipType")
      .sort("-dividendAmount");

    res.json({ distribution: fresh, entries });
  } catch (err) {
    console.error("Pay dividend distribution error:", err);
    res.status(500).json({ message: "Could not process dividend payouts." });
  }
});

/*
  ============================
  LEDGER, AUDIT & REPORTS (server-side, paginated)
  ============================
*/

const pageParams = (req) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  return { page, limit, skip: (page - 1) * limit };
};

// GET /api/admin/ledger/trial-balance?asOf=YYYY-MM-DD   (amounts in naira)
router.get("/ledger/trial-balance", requirePermission("ledger.view"), async (req, res) => {
  try {
    const tb = await trialBalance({ asOf: req.query.asOf });
    res.json({
      accounts: tb.accounts.map((a) => ({
        code: a.code,
        name: a.name,
        type: a.type,
        debit: fromKobo(a.debit),
        credit: fromKobo(a.credit),
        balance: fromKobo(a.balance),
      })),
      totalDebit: fromKobo(tb.totalDebit),
      totalCredit: fromKobo(tb.totalCredit),
      balanced: tb.balanced,
    });
  } catch (err) {
    console.error("Trial balance error:", err);
    res.status(500).json({ message: "Could not load the trial balance." });
  }
});

// GET /api/admin/ledger/entries?page=&limit=&account=&user=&sourceType=&from=&to=
router.get("/ledger/entries", requirePermission("ledger.view"), async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req);
    const q = {};
    if (req.query.account) q["lines.account"] = String(req.query.account);
    if (req.query.user) q["lines.user"] = req.query.user;
    if (req.query.sourceType) q.sourceType = String(req.query.sourceType);
    if (req.query.from || req.query.to) {
      q.postedAt = {};
      if (req.query.from) q.postedAt.$gte = new Date(req.query.from);
      if (req.query.to) q.postedAt.$lte = new Date(req.query.to);
    }

    const [total, rows] = await Promise.all([
      JournalEntry.countDocuments(q),
      JournalEntry.find(q).sort("-postedAt").skip(skip).limit(limit).lean(),
    ]);

    res.json({
      page,
      limit,
      total,
      entries: rows.map((e) => ({
        ...e,
        total: fromKobo(e.totalKobo),
        lines: e.lines.map((l) => ({
          ...l,
          debit: fromKobo(l.debit),
          credit: fromKobo(l.credit),
        })),
      })),
    });
  } catch (err) {
    console.error("Ledger entries error:", err);
    res.status(500).json({ message: "Could not load ledger entries." });
  }
});

// GET /api/admin/audit-logs?page=&limit=&action=&actor=
router.get("/audit-logs", requirePermission("audit.view"), async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req);
    const q = {};
    if (req.query.action) q.action = String(req.query.action);
    if (req.query.actor) q.actor = req.query.actor;

    const [total, logs] = await Promise.all([
      AuditLog.countDocuments(q),
      AuditLog.find(q).sort("-createdAt").skip(skip).limit(limit).lean(),
    ]);
    res.json({ page, limit, total, logs });
  } catch (err) {
    console.error("Audit log error:", err);
    res.status(500).json({ message: "Could not load the audit log." });
  }
});

// GET /api/admin/reports/summary - totals computed in the database, not the browser
router.get("/reports/summary", requirePermission("reports.view"), async (req, res) => {
  try {
    const sum = (rows) => Number(rows[0]?.total || 0);

    const [members, savings, disbursed, outstanding, repaid, withdrawn, dividends] =
      await Promise.all([
        User.countDocuments({ role: { $ne: "admin" } }),
        User.aggregate([
          { $match: { role: { $ne: "admin" } } },
          { $group: { _id: null, total: { $sum: "$savingsBalance" } } },
        ]),
        Loan.aggregate([
          { $match: { disbursedDate: { $ne: null } } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
        Loan.aggregate([
          { $match: { disbursedDate: { $ne: null }, outstandingBalance: { $gt: 0 } } },
          { $group: { _id: null, total: { $sum: "$outstandingBalance" } } },
        ]),
        LoanRepayment.aggregate([
          { $match: { status: "approved" } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
        Withdrawal.aggregate([
          { $match: { status: "success" } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
        DividendEntry.aggregate([
          { $match: { status: "paid" } },
          { $group: { _id: null, total: { $sum: "$dividendAmount" } } },
        ]),
      ]);

    res.json({
      members,
      totalSavings: sum(savings),
      loansDisbursed: sum(disbursed),
      loansOutstanding: sum(outstanding),
      repaymentsReceived: sum(repaid),
      withdrawalsPaid: sum(withdrawn),
      dividendsPaid: sum(dividends),
    });
  } catch (err) {
    console.error("Reports summary error:", err);
    res.status(500).json({ message: "Could not load the report summary." });
  }
});

export default router;