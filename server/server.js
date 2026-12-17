import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import connectDB from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import securityRoutes from "./routes/securityRoutes.js";
import membershipRoutes from "./routes/membershipRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import publicRoutes from "./routes/publicRoutes.js";
import loanRoutes from "./routes/loanRoutes.js";
import kycRoutes from "./routes/kycRoutes.js";
import withdrawalRoutes from "./routes/withdrawalRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import galleryRoutes from "./routes/galleryRoutes.js";
import reconciliationRoutes from "./routes/reconciliationRoutes.js";
import manualContributionRoutes from "./routes/manualContributionRoutes.js";
import savingsSummaryRoutes from "./routes/savingsSummaryRoutes.js";
import { appConfigHandler, appGate } from "./middleware/appGate.js";
import { appDownloadsHandler } from "./utils/apkDownloads.js";
import { startLoanOverdueScheduler } from "./services/loanOverdueService.js";
import { startContributionReminderScheduler } from "./services/contributionReminderService.js";
import { ensureChartOfAccounts } from "./services/ledger.js";
import ussdRoutes from "./routes/ussdRoutes.js";
import deviceRoutes from "./routes/deviceRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import chatAdminRoutes from "./routes/chatAdminRoutes.js";
import accountRoutes from "./routes/accountRoutes.js";
import overdueRoutes from "./routes/overdueRoutes.js";
import adminToolsRoutes from "./routes/adminToolsRoutes.js";
import referralAdminRoutes from "./routes/referralAdminRoutes.js";
import { startDailySummaryScheduler } from "./services/dailySummaryService.js";
import memberExtrasRoutes from "./routes/memberExtrasRoutes.js";
import { adminRouter as announcementAdminRoutes, memberRouter as announcementMemberRoutes } from "./routes/announcementRoutes.js";

connectDB().then(async () => {
  startLoanOverdueScheduler();
  startContributionReminderScheduler();
  startDailySummaryScheduler();
  if (process.env.LEDGER_ENABLED === "true") {
    console.warn(
      "[ledger] LEDGER_ENABLED=true. The accounting ledger has NOT been fully tested against " +
        "real data yet. Keep it false in production until staging verification passes."
    );
  }
  try {
    await ensureChartOfAccounts();
  } catch (err) {
    console.error("Could not seed chart of accounts:", err.message);
  }
});

const app = express();
app.set("trust proxy", 1);
try {
  const { default: helmet } = await import("helmet");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
} catch {
  console.warn("helmet not installed - run `npm install` to enable security headers.");
}


const allowedOrigins = [
  "http://localhost:5173",
  "https://exclusive-cooperative.vercel.app",
  "https://exclusivecooperative.com",
  "https://www.exclusivecooperative.com",
];

app.use(
  cors({
    origin: function (origin, callback) {
      console.log("[CORS] Incoming origin:", origin || "No origin");

      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      console.error("[CORS BLOCKED] Rejected origin:", origin);

      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "X-App-Version",
      "X-App-Platform",
    ],
    exposedHeaders: ["Idempotent-Replay", "Retry-After"],
    credentials: true,
  })
);


app.use(cookieParser());

app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again later." },
  skip: (req) => req.method === "GET" && req.path === "/me",
});

app.get("/api/app-config", appConfigHandler);
app.get("/api/app-downloads", appDownloadsHandler);
app.use("/api", appGate);

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/users/me/savings-summary", savingsSummaryRoutes);
app.use("/api/users", userRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/membership", membershipRoutes);
app.use("/api/admin/reconciliation", reconciliationRoutes);
app.use("/api/admin/manual-contributions", manualContributionRoutes);
app.use("/api/admin/chat", chatAdminRoutes);
app.use("/api/admin/announcements", announcementAdminRoutes);
app.use("/api/admin/overdue", overdueRoutes);
app.use("/api/admin/tools", adminToolsRoutes);
app.use("/api/admin/referrals", referralAdminRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/loans", loanRoutes);
app.use("/api/kyc", kycRoutes);
app.use("/api/withdrawals", withdrawalRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/ussd", ussdRoutes);
app.use("/api/devices", deviceRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/account", accountRoutes);
app.use("/api/announcements", announcementMemberRoutes);
app.use("/api", memberExtrasRoutes);

app.get("/", (req, res) =>
  res.send("Exclusive Cooperative API is running")
);

// 404 for unknown API routes
app.use((req, res) => {
  res.status(404).json({ message: "Not found" });
});
app.use((err, req, res, next) => {
  console.error(err);
  const status = err.status || 500;
  const message =
    process.env.NODE_ENV === "production" && status === 500
      ? "Something went wrong. Please try again later."
      : err.message || "Something went wrong. Please try again later.";
  res.status(status).json({ message });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () =>
  console.log(`Server running on port ${PORT}`)
);
