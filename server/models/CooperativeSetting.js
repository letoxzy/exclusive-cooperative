import mongoose from "mongoose";

const cooperativeSettingSchema = new mongoose.Schema(
  {
    cooperativeName: { type: String, default: "Exclusive Cooperative", trim: true },
    officialEmail: { type: String, default: "", trim: true, lowercase: true },
    phone: { type: String, default: "", trim: true },
    address: { type: String, default: "", trim: true },
    loanMultiplier: { type: Number, default: 2, min: 0, max: 2 },
    // Membership fee, paid online before an application can be submitted.
    // The office switches it on once the free intake is full.
    membershipFeeEnabled: { type: Boolean, default: false },
    membershipFeeAmount: { type: Number, default: 0, min: 0 },
    membershipFeeUpdatedAt: { type: Date, default: null },
    membershipFeeUpdatedByName: { type: String, default: "", trim: true },
    // Withdrawal limits the office can raise or lower (see utils/withdrawalSettings.js).
    withdrawablePercentage: { type: Number, default: 40, min: 1, max: 100 },
    // null = not set by the office (falls back to the server setting / default).
    ussdDailyLimit: { type: Number, default: null, min: 0 },
    withdrawalLimitsUpdatedAt: { type: Date, default: null },
    withdrawalLimitsUpdatedByName: { type: String, default: "", trim: true },
    // Referral reward the office offers (see utils/referral.js).
    referral: {
      enabled: { type: Boolean, default: false },
      // "savings": cash added to the referrer's savings. "interest-free-loan": their next loan has no interest.
      rewardType: { type: String, enum: ["savings", "interest-free-loan"], default: "savings" },
      savingsAmount: { type: Number, default: 0, min: 0, max: 10000000 },
      updatedAt: { type: Date, default: null },
      updatedByName: { type: String, default: "" },
    },
    // When the office answers chat messages (Lagos time). Shown to members in the app.
    chatHours: {
      enabled: { type: Boolean, default: true },
      days: { type: [Number], default: [1, 2, 3, 4, 5] }, // 0 = Sunday
      start: { type: String, default: "08:00" },
      end: { type: String, default: "17:00" },
    },
    repaymentAccountName: {
      type: String,
      default: "Exclusive Cooperative Multipurpose Society Limited",
      trim: true,
    },
    repaymentBank: { type: String, default: "UBA", trim: true },
    repaymentAccountNumber: {
      type: String,
      default: "0123456789",
      trim: true,
    },
  },
  { timestamps: true },
);

export default mongoose.model("CooperativeSetting", cooperativeSettingSchema);
