import mongoose from "mongoose";

// A member's own savings goal. Progress is measured against their savings balance.
const goalSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    target: { type: Number, required: true, min: 1000, max: 1000000000 },
    // Optional date the member hopes to reach the goal by.
    targetDate: { type: Date, default: null },
    // The savings balance when the goal was created, so progress starts at 0.
    startBalance: { type: Number, default: 0, min: 0 },
    achievedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export default mongoose.models.Goal || mongoose.model("Goal", goalSchema);
