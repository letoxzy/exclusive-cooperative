import { buildDailySummary, lagosKey, summaryText } from "../utils/dailySummary.js";

/**
 * Emails the day's figures to the office every evening.
 * Needs: DAILY_SUMMARY_EMAILS (comma separated), EMAILJS_SUMMARY_TEMPLATE_ID
 * (template variables {{email}} {{subject}} {{summary}}), and the usual
 * EMAILJS_SERVICE_ID / EMAILJS_PUBLIC_KEY. Off unless DAILY_SUMMARY_ENABLED=true.
 */
const SEND_HOUR = Number(process.env.DAILY_SUMMARY_HOUR || 19); // Lagos time
let lastSentFor = null;

const recipients = () =>
  String(process.env.DAILY_SUMMARY_EMAILS || "").split(",").map((e) => e.trim()).filter(Boolean);

export async function emailDailySummary(key = lagosKey()) {
  const env = process.env;
  const to = recipients();
  // A second EmailJS account can be used: set the EMAILJS_SUMMARY_* values; each falls back to the main EMAILJS_* one.
  const serviceId = env.EMAILJS_SUMMARY_SERVICE_ID || env.EMAILJS_OTP_SERVICE_ID || env.EMAILJS_SERVICE_ID;
  const publicKey = env.EMAILJS_SUMMARY_PUBLIC_KEY || env.EMAILJS_OTP_PUBLIC_KEY || env.EMAILJS_PUBLIC_KEY;
  const privateKey = env.EMAILJS_SUMMARY_PRIVATE_KEY || env.EMAILJS_OTP_PRIVATE_KEY || env.EMAILJS_PRIVATE_KEY;
  if (!to.length || !env.EMAILJS_SUMMARY_TEMPLATE_ID || !serviceId || !publicKey) {
    throw new Error("Daily summary email is not configured");
  }
  const summary = await buildDailySummary(key);
  const text = summaryText(summary);
  for (const email of to) {
    const body = {
      service_id: serviceId,
      template_id: env.EMAILJS_SUMMARY_TEMPLATE_ID,
      user_id: publicKey,
      template_params: { email, subject: `Daily summary ${key}`, summary: text },
    };
    if (privateKey) body.accessToken = privateKey;
    const r = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error((await r.text()) || "Summary email failed");
  }
  return { sent: to.length };
}

export function startDailySummaryScheduler() {
  if (String(process.env.DAILY_SUMMARY_ENABLED || "").toLowerCase() !== "true") return null;
  const tick = async () => {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
    const today = lagosKey();
    if (hour < SEND_HOUR || lastSentFor === today) return;
    lastSentFor = today; // set first so a failure is not retried every 10 minutes all evening
    try {
      await emailDailySummary(today);
      console.log("Daily summary emailed for", today);
    } catch (err) {
      console.error("Daily summary email failed:", err?.message || err);
    }
  };
  const timer = setInterval(tick, 10 * 60 * 1000);
  timer.unref?.();
  console.log(`Daily summary scheduler started (sends after ${SEND_HOUR}:00 Lagos).`);
  return timer;
}
