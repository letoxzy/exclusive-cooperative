import CooperativeSetting from "../models/CooperativeSetting.js";
import MembershipFeePayment from "../models/MembershipFeePayment.js";
import { createNotificationAndPush } from "./createNotification.js";

const PAYSTACK_BASE = "https://api.paystack.co";

export const MEMBERSHIP_FEE_TYPE = "membership_fee";
export const MEMBERSHIP_FEE_TARGET = 200; // shown to the office; the switch is manual
export const MIN_MEMBERSHIP_FEE = 100;
export const MAX_MEMBERSHIP_FEE = 1000000;

const toKobo = (naira) => Math.round(Number(naira) * 100);

/** { enabled, amount } as set by the office. Off until an admin turns it on. */
export async function getMembershipFeeSettings() {
  const settings = await CooperativeSetting.findOne().lean();
  const amount = Number(settings?.membershipFeeAmount || 0);
  return {
    enabled: Boolean(settings?.membershipFeeEnabled) && amount >= MIN_MEMBERSHIP_FEE,
    amount,
    updatedAt: settings?.membershipFeeUpdatedAt || null,
    updatedByName: settings?.membershipFeeUpdatedByName || "",
  };
}

/** The member's payment that counts, or null. */
export const findPaidMembershipFee = (userId) =>
  MembershipFeePayment.findOne({ user: userId, status: "paid", needsRefund: false });

/**
 * Records a Paystack-confirmed membership fee. Idempotent on `reference`: the
 * verify call, the webhook and reconciliation can all report the same payment,
 * at the same time, and it is only ever counted once.
 *
 * This money is NEVER added to the member's savings.
 */
export async function creditMembershipFee({ userId, amount, reference }) {
  const received = Number(amount);

  const describe = (doc, alreadyProcessed) => ({
    alreadyProcessed,
    amount: doc.amountPaid || received,
    accepted: doc.status === "paid" && !doc.needsRefund,
    needsRefund: Boolean(doc.needsRefund),
    payment: doc,
  });

  let record = await MembershipFeePayment.findOne({ reference });

  if (record && String(record.user) !== String(userId)) {
    throw new Error(`Membership fee reference ${reference} belongs to another account.`);
  }
  if (record && record.status !== "pending") return describe(record, true);

  if (!record) {
    // No checkout of ours matches this charge, so it cannot be trusted to
    // unlock the form. Keep it on record for the office to check.
    try {
      record = await MembershipFeePayment.create({
        user: userId,
        reference,
        amount: received,
        amountPaid: received,
        status: "paid",
        paidAt: new Date(),
        needsRefund: true,
        note: "No matching checkout was found for this payment.",
      });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      const existing = await MembershipFeePayment.findOne({ reference });
      if (!existing) throw err;
      return describe(existing, true);
    }
    console.error("[membership-fee] unmatched payment, check/refund:", reference, received);
    return describe(record, false);
  }

  const underpaid = toKobo(received) < toKobo(record.amount);
  const duplicate = !underpaid && Boolean(await findPaidMembershipFee(userId));

  const changes = {
    status: underpaid ? "underpaid" : "paid",
    amountPaid: received,
    paidAt: new Date(),
    needsRefund: underpaid || duplicate,
    note: underpaid
      ? "Less than the membership fee was received."
      : duplicate
        ? "The membership fee had already been paid."
        : "",
  };

  // Only the request that moves it out of "pending" carries on.
  const claim = (set) =>
    MembershipFeePayment.findOneAndUpdate(
      { reference, status: "pending" },
      { $set: set },
      { new: true }
    );

  let updated;
  try {
    updated = await claim(changes);
  } catch (err) {
    if (err?.code !== 11000) throw err;
    // Another payment by this member was counted a moment earlier.
    updated = await claim({
      ...changes,
      needsRefund: true,
      note: "The membership fee had already been paid.",
    });
  }

  if (!updated) {
    return describe(await MembershipFeePayment.findOne({ reference }), true);
  }

  const money = `₦${received.toLocaleString()}`;
  try {
    await createNotificationAndPush({
      user: userId,
      type: "membership",
      title: updated.needsRefund ? "Membership Payment Needs Attention" : "Membership Fee Paid",
      message: updated.needsRefund
        ? `We received ${money} but it could not be used for your membership fee. Please contact the cooperative office about a refund. Reference: ${reference}`
        : `Your membership fee of ${money} was received. Open the membership form and submit your application if you have not done so.`,
      data: { reference, amount: received },
    });
  } catch (err) {
    console.error("Membership fee notification error:", err.message);
  }

  return describe(updated, false);
}

/** Asks Paystack about one reference. Returns the transaction data or null. */
export async function verifyWithPaystack(reference) {
  const response = await fetch(
    `${PAYSTACK_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
      signal: AbortSignal.timeout(10000),
    }
  );
  const body = await response.json().catch(() => ({}));
  return body?.status ? body.data : null;
}

/**
 * Safety net if both the return from checkout and the webhook were missed:
 * re-checks the member's unfinished checkouts with Paystack, so nobody who has
 * paid is asked to pay again. Returns the counting payment, or null.
 */
export async function syncMembershipFee(userId) {
  const paid = await findPaidMembershipFee(userId);
  if (paid) return paid;

  const pending = await MembershipFeePayment.find({ user: userId, status: "pending" })
    .sort("-createdAt")
    .limit(10);

  for (const item of pending) {
    try {
      const data = await verifyWithPaystack(item.reference);
      if (
        data?.status === "success" &&
        (!data.currency || data.currency === "NGN") &&
        data.metadata?.type === MEMBERSHIP_FEE_TYPE &&
        String(data.metadata?.userId || "") === String(userId)
      ) {
        const result = await creditMembershipFee({
          userId,
          amount: Number(data.amount || 0) / 100,
          reference: item.reference,
        });
        if (result.accepted) return result.payment;
      }
    } catch (err) {
      console.error("[membership-fee] could not re-check", item.reference, err.message);
    }
  }

  return findPaidMembershipFee(userId);
}
