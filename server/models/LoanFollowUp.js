import mongoose from "mongoose";

// One reminder the office sent about an overdue loan (kept as a history and
// used to stop the same member being nagged more than once a day).
const loanFollowUpSchema = new mongoose.Schema(
  {
    loan: { type: mongoose.Schema.Types.ObjectId, ref: "Loan", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    channel: { type: String, enum: ["push", "sms"], required: true },
    message: { type: String, default: "" },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    sentByName: { type: String, default: "" },
    delivered: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export default mongoose.models.LoanFollowUp || mongoose.model("LoanFollowUp", loanFollowUpSchema);
