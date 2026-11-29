import mongoose from "mongoose";

// A membership form that has been started but not submitted. One per account.
// Kept apart from Membership on purpose: everywhere else in the system, a
// Membership document means "this person has submitted an application".
const membershipDraftSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    // 1 to 5: where the applicant stopped, and the furthest step reached.
    step: { type: Number, default: 1, min: 1, max: 5 },
    maxStep: { type: Number, default: 1, min: 1, max: 5 },
    passportPhotoUrl: { type: String, default: "" },
    signatureUrl: { type: String, default: "" },
  },
  { timestamps: true, minimize: false }
);

export default mongoose.model("MembershipDraft", membershipDraftSchema);
