import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";
import { requirePermission } from "../middleware/adminPermission.js";
import User from "../models/User.js";
import SavingsTransaction from "../models/SavingsTransaction.js";
import Withdrawal from "../models/Withdrawal.js";
import Loan from "../models/Loan.js";
import LoanRepayment from "../models/LoanRepayment.js";
import { audit } from "../utils/audit.js";
import { buildDailySummary, dayRange, lagosKey, validKey } from "../utils/dailySummary.js";
import { emailDailySummary } from "../services/dailySummaryService.js";

/**
 *   GET  /api/admin/tools/summary?date=YYYY-MM-DD   figures for one day
 *   POST /api/admin/tools/summary/email             email today's summary now
 *   GET  /api/admin/tools/export/:kind?from=&to=    Excel-ready CSV download
 */
const router = express.Router();
router.use(protect, adminOnly);

router.get("/summary", requirePermission("overview.view"), async (req, res) => {
  try {
    const key = req.query.date ? String(req.query.date) : lagosKey();
    if (!validKey(key)) return res.status(400).json({ message: "Use a date like 2026-12-14." });
    if (key > lagosKey()) return res.status(400).json({ message: "That day has not happened yet." });
    res.json({ summary: await buildDailySummary(key) });
  } catch (err) {
    console.error("Daily summary error:", err);
    res.status(500).json({ message: "Could not build the summary." });
  }
});

router.post("/summary/email", requirePermission("overview.view"), async (req, res) => {
  try {
    const out = await emailDailySummary(lagosKey());
    await audit(req, "summary.email", "Summary", "", out);
    res.json(out);
  } catch (err) {
    const notSet = /not configured/.test(err?.message || "");
    if (!notSet) console.error("Summary email error:", err?.message || err);
    res.status(notSet ? 400 : 502).json({
      message: notSet
        ? "Email is not set up yet. Add DAILY_SUMMARY_EMAILS and EMAILJS_SUMMARY_TEMPLATE_ID on the server."
        : "The summary email could not be sent.",
    });
  }
});

// ---- export --------------------------------------------------------------------------
const MAX_ROWS = 50000;
const MAX_DAYS = 366;

// Cells that start with = + - @ would run as formulas in Excel.
const cell = (v) => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  let s = v instanceof Date ? lagosStamp(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const lagosStamp = (d) =>
  Number.isNaN(new Date(d).getTime())
    ? ""
    : new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .format(new Date(d))
        .replace(",", "");
const toCsv = (headers, rows) => "﻿" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

const nameMap = async (ids) => {
  const users = ids.length ? await User.find({ _id: { $in: [...new Set(ids.map(String))] } }).select("fullName email phone").lean() : [];
  return new Map(users.map((u) => [String(u._id), u]));
};

const KINDS = {
  members: {
    label: "Members",
    run: async ({ range }) => {
      const rows = await User.find({ role: "member", createdAt: { $gte: range.start, $lt: range.end } }).sort({ createdAt: 1 }).limit(MAX_ROWS + 1).lean();
      return {
        headers: ["Joined", "Full name", "Email", "Phone", "Approved member", "Savings balance"],
        rows: rows.map((u) => [u.createdAt, u.fullName, u.email, u.phone, u.isApprovedMember ? "Yes" : "No", u.savingsBalance || 0]),
      };
    },
  },
  contributions: {
    label: "Contributions",
    run: async ({ range }) => {
      const rows = await SavingsTransaction.find({ createdAt: { $gte: range.start, $lt: range.end } }).sort({ createdAt: 1 }).limit(MAX_ROWS + 1).lean();
      const who = await nameMap(rows.map((r) => r.user));
      return {
        headers: ["Date", "Member", "Email", "Amount", "Status", "Method", "Period", "Reference", "Reversed"],
        rows: rows.map((r) => [r.createdAt, who.get(String(r.user))?.fullName, who.get(String(r.user))?.email, r.amount, r.status, r.method, r.contributionPeriod, r.reference, r.reversedAt ? "Yes" : ""]),
      };
    },
  },
  withdrawals: {
    label: "Withdrawals",
    run: async ({ range }) => {
      const rows = await Withdrawal.find({ createdAt: { $gte: range.start, $lt: range.end } }).sort({ createdAt: 1 }).limit(MAX_ROWS + 1).lean();
      const who = await nameMap(rows.map((r) => r.user));
      return {
        headers: ["Date", "Member", "Email", "Amount", "Source", "Status", "Paid at", "Failure reason"],
        rows: rows.map((r) => [r.createdAt, who.get(String(r.user))?.fullName, who.get(String(r.user))?.email, r.amount, r.source, r.status, r.paidAt, r.failureReason]),
      };
    },
  },
  loans: {
    label: "Loans",
    run: async ({ range }) => {
      const rows = await Loan.find({ createdAt: { $gte: range.start, $lt: range.end } }).sort({ createdAt: 1 }).limit(MAX_ROWS + 1).lean();
      const who = await nameMap(rows.map((r) => r.user));
      return {
        headers: ["Applied", "Member", "Email", "Type", "Amount", "Months", "Total repayment", "Paid so far", "Outstanding", "Status", "Disbursed"],
        rows: rows.map((r) => [r.applicationDate || r.createdAt, who.get(String(r.user))?.fullName, who.get(String(r.user))?.email, r.loanType, r.amount, r.termMonths, r.totalRepayment, r.amountPaid, r.outstandingBalance, r.status, r.disbursedDate]),
      };
    },
  },
  repayments: {
    label: "Loan repayments",
    run: async ({ range }) => {
      const rows = await LoanRepayment.find({ createdAt: { $gte: range.start, $lt: range.end } }).sort({ createdAt: 1 }).limit(MAX_ROWS + 1).lean();
      const who = await nameMap(rows.map((r) => r.user));
      return {
        headers: ["Date", "Member", "Email", "Amount", "Status", "Method"],
        rows: rows.map((r) => [r.createdAt, who.get(String(r.user))?.fullName, who.get(String(r.user))?.email, r.amount, r.status, r.method]),
      };
    },
  },
};

router.get("/export-kinds", requirePermission("export.data"), (_req, res) =>
  res.json({ kinds: Object.entries(KINDS).map(([id, k]) => ({ id, label: k.label })) }),
);

router.get("/export/:kind", requirePermission("export.data"), async (req, res) => {
  try {
    const kind = KINDS[req.params.kind];
    if (!kind) return res.status(404).json({ message: "Unknown export." });
    const from = String(req.query.from || "");
    const to = String(req.query.to || "");
    if (!validKey(from) || !validKey(to)) return res.status(400).json({ message: "Choose a start and end date." });
    if (to < from) return res.status(400).json({ message: "The end date is before the start date." });
    const range = { start: dayRange(from).start, end: dayRange(to).end };
    if ((range.end - range.start) / 86400000 > MAX_DAYS) {
      return res.status(400).json({ message: "Choose a period of one year or less." });
    }

    const { headers, rows } = await kind.run({ range });
    if (rows.length > MAX_ROWS) {
      return res.status(400).json({ message: `That is more than ${MAX_ROWS.toLocaleString()} rows. Choose a shorter period.` });
    }
    await audit(req, "export.download", "Export", "", { kind: req.params.kind, from, to, rows: rows.length });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${req.params.kind}-${from}-to-${to}.csv"`);
    res.setHeader("X-Row-Count", String(rows.length));
    // The website is on another origin, so it can only read this header if it is exposed.
    res.setHeader("Access-Control-Expose-Headers", "X-Row-Count, Content-Disposition");
    res.send(toCsv(headers, rows));
  } catch (err) {
    console.error("Export error:", err);
    res.status(500).json({ message: "The export could not be created." });
  }
});

export default router;
