// Which alert categories a member can switch off, and which notification
// types belong to each. Anything not listed here (security, membership,
// announcements, chat) is always sent.
//
// This must match the three groups shown in the app's Notification settings:
//   Transactions - savings, withdrawals, dividends and shareholding
//   Loans        - loan applications, approvals, eligibility and repayments
//   Account & security - cannot be switched off

export const CATEGORY_OF_TYPE = {
  savings: "transactions",
  withdrawal: "transactions",
  dividend: "transactions",
  shareholding: "transactions",
  loan: "loans",
  "loan-eligibility": "loans",
  repayment: "loans",
};

export const MUTABLE_CATEGORIES = ["transactions", "loans"];

/** True when this member wants a push alert for this notification type. */
export function pushAllowed(prefs, type) {
  const category = CATEGORY_OF_TYPE[type];
  if (!category) return true;
  return prefs?.[category] !== false;
}
