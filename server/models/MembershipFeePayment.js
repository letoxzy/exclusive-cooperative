import mongoose from "mongoose";

// One document per Paystack checkout started for the membership fee.
const membershipFeePaymentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    reference: { type: String, required: true, unique: true },
    // The fee (naira) at the moment the checkout was started.
    amount: { type: Number, required: true, min: 0 },
    // What Paystack says was actually collected (naira).
    amountPaid: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["pending", "paid", "underpaid"], default: "pending" },
    paidAt: { type: Date, default: null },
    // Set once the payment has been used to submit an application.
    application: { type: mongoose.Schema.Types.ObjectId, ref: "Membership", default: null },
    // Money received that does not count (paid twice, wrong amount...).
    // Flagged for the office to refund; never silently kept.
    needsRefund: { type: Boolean, default: false },
    // "final-rejection" marks a good payment that is only listed for refund
    // because the application was refused for good.
    refundReason: { type: String, default: "" },
    refundedAt: { type: Date, default: null },
    refundedByName: { type: String, default: "" },
    note: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { timestamps: true }
);

// The database itself guarantees a member has at most ONE payment that counts,
// even if two payments are confirmed at the same moment.
membershipFeePaymentSchema.index(
  { user: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "paid", needsRefund: false },
    name: "one_counting_fee_per_user",
  }
);

export default mongoose.model("MembershipFeePayment", membershipFeePaymentSchema);
