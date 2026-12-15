import express from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { protect } from "../middleware/authMiddleware.js";
import { memberOnly } from "../middleware/membershipMiddleware.js";
import User from "../models/User.js";
import { alertSecurityChange } from "../utils/securityAlerts.js";
import { sendLoginOtpEmail, maskEmail } from "../utils/loginOtp.js";
import { sendSms, normalizeNgPhone } from "../sms.js";
import { phoneAlreadyUsed, phoneKey } from "../utils/memberIdentity.js";

/**
 * Account self-service for members:
 *   POST /api/account/withdrawal-pin/reset   forgot the withdrawal PIN
 *   POST /api/account/contact/request        start changing email / phone
 *   POST /api/account/contact/confirm        finish it with the 6-digit code
 *
 * Both are protected by the account PASSWORD (so someone holding an unlocked
 * phone cannot take over the account), and the contact change also needs a
 * code sent to the NEW address / number (so a typo cannot lock the member out).
 */

const router = express.Router();
router.use(protect, memberOnly);

// ---- tiny in-memory limiter (per member) --------------------------------------
const hits = new Map();
function tooMany(key, max, windowMs) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}
// Only wrong passwords should count against the PIN-reset limit.
function failedAttempt(key, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
}
function failedCount(key, windowMs) {
  const now = Date.now();
  return (hits.get(key) || []).filter((t) => now - t < windowMs).length;
}

const PW_WINDOW = 15 * 60 * 1000;
const PW_MAX_WRONG = 5;

async function checkPassword(userId, password) {
  const member = await User.findById(userId).select("+password");
  if (!member) return { ok: false, status: 401, message: "Please sign in again." };

  const key = `pw:${userId}`;
  if (failedCount(key, PW_WINDOW) >= PW_MAX_WRONG) {
    return {
      ok: false,
      status: 429,
      message: "Too many wrong passwords. Please wait 15 minutes and try again.",
    };
  }
  const ok = await bcrypt.compare(String(password || ""), member.password);
  if (!ok) {
    failedAttempt(key, PW_WINDOW);
    return { ok: false, status: 401, message: "That password is not correct." };
  }
  return { ok: true, member };
}

// ---- forgot withdrawal PIN ------------------------------------------------------
router.post("/withdrawal-pin/reset", async (req, res) => {
  try {
    const { password, newPin, confirmPin } = req.body || {};
    if (!/^\d{4}$/.test(String(newPin || ""))) {
      return res.status(400).json({ message: "The new PIN must be exactly 4 digits." });
    }
    if (String(newPin) !== String(confirmPin)) {
      return res.status(400).json({ message: "The two PINs do not match." });
    }
    // Trivial PINs are easy to guess.
    if (/^(\d)\1{3}$/.test(String(newPin)) || ["1234", "4321", "0123"].includes(String(newPin))) {
      return res.status(400).json({ message: "Choose a PIN that is harder to guess." });
    }

    const check = await checkPassword(req.user._id, password);
    if (!check.ok) return res.status(check.status).json({ message: check.message });

    const member = await User.findById(req.user._id).select(
      "+withdrawalPinHash +withdrawalPinFailedAttempts +withdrawalPinLockedUntil",
    );
    member.withdrawalPinHash = await bcrypt.hash(String(newPin), 12);
    member.withdrawalPinFailedAttempts = 0;
    member.withdrawalPinLockedUntil = null;
    await member.save();

    void alertSecurityChange(member._id, "withdrawal-pin-reset");
    res.json({ message: "Your withdrawal PIN has been reset.", hasWithdrawalPin: true });
  } catch (err) {
    console.error("Withdrawal PIN reset:", err);
    res.status(500).json({ message: "Could not reset the PIN. Please try again." });
  }
});

// ---- change email / phone --------------------------------------------------------
const CODE_EXPIRY_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

const codeSecret = () => `${process.env.JWT_SECRET}:contact-change`;
const hashCode = (userId, field, value, code) =>
  crypto.createHmac("sha256", codeSecret()).update(`${userId}:${field}:${value}:${code}`).digest("hex");

const emailLooksValid = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 120;

router.post("/contact/request", async (req, res) => {
  try {
    if (tooMany(`contact:${req.user._id}`, 5, 60 * 60 * 1000)) {
      return res.status(429).json({ message: "Too many tries. Please wait an hour and try again." });
    }

    const field = req.body?.field;
    if (!["email", "phone"].includes(field)) {
      return res.status(400).json({ message: "Choose email or phone." });
    }

    let value;
    if (field === "email") {
      value = String(req.body?.value || "").trim().toLowerCase();
      if (!emailLooksValid(value)) return res.status(400).json({ message: "Enter a valid email address." });
    } else {
      value = normalizeNgPhone(req.body?.value);
      if (!value) return res.status(400).json({ message: "Enter a valid Nigerian phone number." });
    }

    const check = await checkPassword(req.user._id, req.body?.password);
    if (!check.ok) return res.status(check.status).json({ message: check.message });
    const member = check.member;

    if (field === "email") {
      if (value === member.email) return res.status(400).json({ message: "That is already your email." });
      if (await User.exists({ email: value })) {
        return res.status(400).json({ message: "Another account already uses that email." });
      }
    } else {
      if (phoneKey(value) === phoneKey(member.phone)) {
        return res.status(400).json({ message: "That is already your phone number." });
      }
      if (await phoneAlreadyUsed(value)) {
        return res.status(400).json({ message: "Another account already uses that number." });
      }
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    await User.updateOne(
      { _id: member._id },
      {
        $set: {
          pendingContact: {
            field,
            value,
            hash: hashCode(member._id, field, value, code),
            expires: new Date(Date.now() + CODE_EXPIRY_MS),
            attempts: 0,
          },
        },
      },
    );

    try {
      if (field === "email") {
        await sendLoginOtpEmail({ email: value, name: member.fullName, code });
      } else {
        await sendSms(value, `Exclusive Cooperative: your code to confirm this number is ${code}. It expires in 10 minutes. Do not share it.`);
      }
    } catch (sendError) {
      console.error("Contact change code not sent:", sendError?.message || sendError);
      await User.updateOne({ _id: member._id }, { $set: { pendingContact: null } });
      return res.status(503).json({
        message: `We could not send the code to that ${field === "email" ? "email" : "number"} right now. Please try again later.`,
      });
    }

    res.json({
      message: `We sent a 6-digit code to ${field === "email" ? maskEmail(value) : value}.`,
      field,
      sentTo: field === "email" ? maskEmail(value) : value,
      expiresInSeconds: Math.round(CODE_EXPIRY_MS / 1000),
    });
  } catch (err) {
    console.error("Contact change request:", err);
    res.status(500).json({ message: "Could not start the change. Please try again." });
  }
});

router.post("/contact/confirm", async (req, res) => {
  try {
    const code = String(req.body?.code || "").replace(/\D/g, "");
    if (code.length !== 6) return res.status(400).json({ message: "Enter the 6-digit code." });

    const member = await User.findById(req.user._id).select("+pendingContact");
    const pending = member?.pendingContact;
    if (!pending?.value || !pending.expires || pending.expires < new Date()) {
      return res.status(400).json({ message: "That code has expired. Please start again." });
    }
    if ((pending.attempts || 0) >= MAX_CODE_ATTEMPTS) {
      await User.updateOne({ _id: member._id }, { $set: { pendingContact: null } });
      return res.status(429).json({ message: "Too many wrong codes. Please start again." });
    }

    const expected = Buffer.from(String(pending.hash || ""), "hex");
    const actual = Buffer.from(hashCode(member._id, pending.field, pending.value, code), "hex");
    const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!matches) {
      await User.updateOne({ _id: member._id }, { $inc: { "pendingContact.attempts": 1 } });
      return res.status(400).json({ message: "That code is not correct." });
    }

    // Someone else may have taken it while the code was in the post.
    if (pending.field === "email" && (await User.exists({ email: pending.value, _id: { $ne: member._id } }))) {
      await User.updateOne({ _id: member._id }, { $set: { pendingContact: null } });
      return res.status(400).json({ message: "Another account now uses that email." });
    }
    if (pending.field === "phone" && (await phoneAlreadyUsed(pending.value))) {
      await User.updateOne({ _id: member._id }, { $set: { pendingContact: null } });
      return res.status(400).json({ message: "Another account now uses that number." });
    }

    const oldEmail = member.email;
    try {
      await User.updateOne(
        { _id: member._id },
        { $set: { [pending.field]: pending.value, pendingContact: null } },
      );
    } catch (dupe) {
      if (dupe?.code === 11000) {
        return res.status(400).json({ message: "Another account already uses that." });
      }
      throw dupe;
    }

    void alertSecurityChange(member._id, pending.field === "email" ? "email-changed" : "phone-changed", {
      to: pending.field === "email" ? maskEmail(pending.value) : pending.value,
      from: pending.field === "email" ? oldEmail : undefined,
    });

    res.json({
      message: pending.field === "email" ? "Your email has been changed." : "Your phone number has been changed.",
      field: pending.field,
      value: pending.value,
    });
  } catch (err) {
    console.error("Contact change confirm:", err);
    res.status(500).json({ message: "Could not confirm the change. Please try again." });
  }
});

export default router;
