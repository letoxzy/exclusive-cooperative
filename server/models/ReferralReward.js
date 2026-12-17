import mongoose from "mongoose";

// One row per referred member (the unique index is what stops a double reward).
const referralRewardSchema = new mongoose.Schema(
  {
    referrer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    referred: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    // What the office had set when it was earned.
    rewardType: { type: String, enum: ["savings", "interest-free-loan"], required: true },
    amount: { type: Number, default: 0, min: 0 }, // naira added to savings (0 for a loan reward)
    status: {
      type: String,
      enum: ["processing", "granted", "not-applicable"],
      default: "processing",
    },
    note: { type: String, default: "" },
    grantedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.model("ReferralReward", referralRewardSchema);
