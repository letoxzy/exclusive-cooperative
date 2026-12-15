import User from "../models/User.js";
import SavingsTransaction from "../models/SavingsTransaction.js";
import Withdrawal from "../models/Withdrawal.js";
import Loan from "../models/Loan.js";
import LoanRepayment from "../models/LoanRepayment.js";
import ChatThread from "../models/ChatThread.js";

export const lagosKey = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(d));

export const validKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(String(k || "")) && !Number.isNaN(new Date(`${k}T00:00:00+01:00`).getTime());

/** [start, end) of a Lagos calendar day. */
export function dayRange(key) {
  const start = new Date(`${key}T00:00:00+01:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

const sum = (rows, f = (r) => r.amount) => Math.round(rows.reduce((s, r) => s + Number(f(r) || 0), 0) * 100) / 100;
const within = (value, { start, end }) => {
  if (!value) return false;
  const t = new Date(value).getTime();
  return t >= start.getTime() && t < end.getTime();
};

/** Everything the office wants to know about one day. */
export async function buildDailySummary(key = lagosKey()) {
  const range = dayRange(key);
  const inDay = { $gte: range.start, $lt: range.end };

  const [newMembers, savings, withdrawals, loansApplied, loansApproved, loansDisbursed, repayments, openLoans, waiting] =
    await Promise.all([
      User.find({ role: "member", createdAt: inDay }).select("_id").lean(),
      SavingsTransaction.find({ createdAt: inDay, status: "approved" }).select("amount reversedAt").lean(),
      Withdrawal.find({ createdAt: inDay }).select("amount status").lean(),
      Loan.find({ applicationDate: inDay }).select("amount").lean(),
      Loan.find({ approvedDate: inDay }).select("amount").lean(),
      Loan.find({ disbursedDate: inDay }).select("amount").lean(),
      LoanRepayment.find({ createdAt: inDay, status: "approved" }).select("amount").lean(),
      Loan.find({ status: { $in: ["active", "overdue"] }, outstandingBalance: { $gt: 0 } }).select("outstandingBalance repaymentSchedule status").lean(),
      ChatThread.countDocuments({ unreadForAdmin: { $gt: 0 } }),
    ]);

  const contributions = savings.filter((s) => !s.reversedAt);
  const now = new Date();
  const lateLoans = openLoans.filter((l) => {
    const last = (l.repaymentSchedule || []).reduce((m, i) => (i?.dueDate && (!m || new Date(i.dueDate) > m) ? new Date(i.dueDate) : m), null);
    return last && lagosKey(last) < lagosKey(now);
  });
  const paid = withdrawals.filter((w) => w.status === "success");

  return {
    date: key,
    generatedAt: new Date(),
    members: { joined: newMembers.length },
    contributions: { count: contributions.length, total: sum(contributions) },
    withdrawals: {
      count: withdrawals.length,
      total: sum(withdrawals),
      paidCount: paid.length,
      paidTotal: sum(paid),
      processing: withdrawals.filter((w) => w.status === "processing").length,
      failed: withdrawals.filter((w) => ["failed", "rejected"].includes(w.status)).length,
    },
    loans: {
      applied: loansApplied.length,
      appliedTotal: sum(loansApplied),
      approved: loansApproved.length,
      disbursed: loansDisbursed.length,
      disbursedTotal: sum(loansDisbursed),
    },
    repayments: { count: repayments.length, total: sum(repayments) },
    overdue: { count: lateLoans.length, outstanding: sum(lateLoans, (l) => l.outstandingBalance) },
    chat: { waiting },
  };
}

const naira = (n) => `₦${Number(n || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;

/** Plain-text version, used for the email. */
export function summaryText(s) {
  return [
    `Exclusive Cooperative - daily summary for ${s.date}`,
    "",
    `New members: ${s.members.joined}`,
    `Contributions: ${s.contributions.count} totalling ${naira(s.contributions.total)}`,
    `Withdrawals: ${s.withdrawals.count} requested (${naira(s.withdrawals.total)}); ${s.withdrawals.paidCount} paid (${naira(s.withdrawals.paidTotal)}); ${s.withdrawals.processing} processing; ${s.withdrawals.failed} failed/rejected`,
    `Loans: ${s.loans.applied} applied (${naira(s.loans.appliedTotal)}); ${s.loans.approved} approved; ${s.loans.disbursed} disbursed (${naira(s.loans.disbursedTotal)})`,
    `Loan repayments: ${s.repayments.count} totalling ${naira(s.repayments.total)}`,
    `Overdue loans now: ${s.overdue.count} owing ${naira(s.overdue.outstanding)}`,
    `Chats waiting for a reply: ${s.chat.waiting}`,
  ].join("\n");
}

export { within };
