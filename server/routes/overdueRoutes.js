import express from "express";
import mongoose from "mongoose";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import Loan from "../models/Loan.js";
import LoanFollowUp from "../models/LoanFollowUp.js";
import User from "../models/User.js";
import { audit } from "../utils/audit.js";
import { createNotificationAndPush } from "../utils/createNotification.js";
import { sendSms } from "../sms.js";

/**
 * Overdue-loan follow-up for the office.
 *   GET  /api/admin/overdue                 loans past their final due date
 *   POST /api/admin/overdue/:loanId/remind  one reminder (push or SMS)
 *   POST /api/admin/overdue/remind-all      push to everyone not reminded today
 */
const router = express.Router();
router.use(protect, adminOnly, requirePermission("loans.followup"));

const DAY_MS = 24 * 60 * 60 * 1000;
const COOLDOWN_MS = DAY_MS; // one reminder per loan per day
const MAX_BULK = 200;

const naira = (n) => `₦${Number(n || 0).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
const lagosDay = (d) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(d));
const dayNumber = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};

const finalDue = (loan) =>
  (loan.repaymentSchedule || []).reduce((latest, i) => {
    const d = i?.dueDate ? new Date(i.dueDate) : null;
    if (!d || Number.isNaN(d.getTime())) return latest;
    return !latest || d > latest ? d : latest;
  }, null);

const daysLate = (loan, now = new Date()) => {
  const due = finalDue(loan);
  return due ? dayNumber(lagosDay(now)) - dayNumber(lagosDay(due)) : 0;
};

export const defaultMessage = (member, loan, late) => {
  const first = String(member?.fullName || "Member").trim().split(/\s+/)[0];
  return (
    `Dear ${first}, your loan repayment is ${late} day${late === 1 ? "" : "s"} overdue. ` +
    `You now owe ${naira(loan.outstandingBalance)}. Please pay as soon as you can to stop extra charges, ` +
    `or contact the office if you need help.`
  );
};

async function overdueLoans() {
  const loans = await Loan.find({
    status: { $in: ["active", "overdue"] },
    outstandingBalance: { $gt: 0 },
  }).lean();
  const now = new Date();
  const late = loans.filter((l) => daysLate(l, now) > 0);
  const ids = late.map((l) => l._id);
  const [members, followUps] = await Promise.all([
    User.find({ _id: { $in: late.map((l) => l.user) } }).select("fullName email phone").lean(),
    ids.length ? LoanFollowUp.find({ loan: { $in: ids } }).sort({ createdAt: -1 }).lean() : [],
  ]);
  const memberById = new Map(members.map((m) => [String(m._id), m]));
  const lastByLoan = new Map();
  const countByLoan = new Map();
  for (const f of followUps) {
    const k = String(f.loan);
    if (!lastByLoan.has(k)) lastByLoan.set(k, f);
    countByLoan.set(k, (countByLoan.get(k) || 0) + 1);
  }
  return late
    .map((l) => {
      const m = memberById.get(String(l.user));
      const last = lastByLoan.get(String(l._id));
      const lateDays = daysLate(l, now);
      const lastAt = last ? new Date(last.createdAt) : null;
      return {
        loanId: String(l._id),
        memberId: String(l.user),
        member: { fullName: m?.fullName || "Member", email: m?.email || "", phone: m?.phone || "" },
        loanType: l.loanType,
        amount: l.amount,
        outstandingBalance: l.outstandingBalance,
        overdueChargeTotal: l.overdueChargeTotal || 0,
        finalDueDate: finalDue(l),
        daysLate: lateDays,
        followUps: countByLoan.get(String(l._id)) || 0,
        lastFollowUpAt: lastAt,
        lastFollowUpChannel: last?.channel || null,
        canRemindAt: lastAt ? new Date(lastAt.getTime() + COOLDOWN_MS) : null,
        remindable: !lastAt || now - lastAt >= COOLDOWN_MS,
        suggestedMessage: defaultMessage(m, l, lateDays),
      };
    })
    .sort((a, b) => b.daysLate - a.daysLate);
}

router.get("/", async (_req, res) => {
  try {
    const loans = await overdueLoans();
    res.json({
      loans,
      totals: {
        count: loans.length,
        outstanding: Math.round(loans.reduce((s, l) => s + Number(l.outstandingBalance || 0), 0) * 100) / 100,
        remindable: loans.filter((l) => l.remindable).length,
        severe: loans.filter((l) => l.daysLate > 30).length,
      },
    });
  } catch (err) {
    console.error("Overdue list error:", err);
    res.status(500).json({ message: "Could not load the overdue loans." });
  }
});

async function deliver({ req, loan, member, channel, message }) {
  let delivered = true;
  if (channel === "sms") {
    if (!member.phone) throw Object.assign(new Error("This member has no phone number."), { status: 400 });
    await sendSms(member.phone, `Exclusive Cooperative: ${message}`);
  } else {
    await createNotificationAndPush({
      user: member,
      type: "loan",
      title: "Loan Repayment Overdue",
      message,
      data: { loanId: String(loan._id), kind: "admin-reminder" },
    });
  }
  await LoanFollowUp.create({
    loan: loan._id,
    user: member._id,
    channel,
    message,
    sentBy: req.user._id,
    sentByName: String(req.user.fullName || "").trim(),
    delivered,
  });
}

router.post("/remind-all", async (req, res) => {
  try {
    const loans = (await overdueLoans()).filter((l) => l.remindable).slice(0, MAX_BULK);
    let sent = 0;
    let failed = 0;
    for (const l of loans) {
      try {
        const [loan, member] = await Promise.all([Loan.findById(l.loanId), User.findById(l.memberId)]);
        if (!loan || !member) continue;
        await deliver({ req, loan, member, channel: "push", message: l.suggestedMessage });
        sent += 1;
      } catch (err) {
        failed += 1;
        console.error("Bulk overdue reminder failed:", err?.message || err);
      }
    }
    await audit(req, "loan.remind-all", "Loan", "", { sent, failed });
    res.json({ sent, failed, skipped: Math.max(0, (await overdueLoans()).length - sent - failed) });
  } catch (err) {
    console.error("Overdue remind-all error:", err);
    res.status(500).json({ message: "The reminders could not be sent." });
  }
});

router.post("/:loanId/remind", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.loanId)) return res.status(400).json({ message: "Invalid loan." });
    const channel = req.body?.channel === "sms" ? "sms" : "push";

    const loan = await Loan.findById(req.params.loanId);
    if (!loan || !["active", "overdue"].includes(loan.status) || Number(loan.outstandingBalance) <= 0) {
      return res.status(404).json({ message: "This loan is not overdue any more." });
    }
    const late = daysLate(loan);
    if (late <= 0) return res.status(400).json({ message: "This loan is not past its due date." });

    const last = await LoanFollowUp.findOne({ loan: loan._id }).sort({ createdAt: -1 }).lean();
    if (last && Date.now() - new Date(last.createdAt).getTime() < COOLDOWN_MS) {
      return res.status(429).json({ message: "This member was already reminded in the last 24 hours." });
    }

    const member = await User.findById(loan.user);
    if (!member) return res.status(404).json({ message: "Member not found." });

    let message = String(req.body?.message || "").trim();
    if (!message) message = defaultMessage(member, loan, late);
    if (message.length > 300) return res.status(400).json({ message: "Keep the message under 300 characters." });

    try {
      await deliver({ req, loan, member, channel, message });
    } catch (err) {
      if (err.status === 400) return res.status(400).json({ message: err.message });
      console.error("Overdue reminder delivery failed:", err?.message || err);
      return res.status(503).json({
        message: channel === "sms" ? "The SMS could not be sent right now." : "The reminder could not be sent right now.",
      });
    }
    await audit(req, "loan.remind", "Loan", loan._id, { channel, member: member.email });
    res.json({ ok: true, channel });
  } catch (err) {
    console.error("Overdue remind error:", err);
    res.status(500).json({ message: "The reminder could not be sent." });
  }
});

export default router;
