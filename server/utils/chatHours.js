import CooperativeSetting from "../models/CooperativeSetting.js";

/**
 * Office hours for chat (Africa/Lagos). They only decide what the member is TOLD
 * ("We reply Mon-Fri, 8:00am-5:00pm"); a message can always be sent.
 */
export const DEFAULT_HOURS = { enabled: true, days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" };
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const validTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ""));

export function cleanHours(input = {}) {
  const days = Array.from(new Set((Array.isArray(input.days) ? input.days : []).map(Number)))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    .sort((a, b) => a - b);
  return {
    enabled: input.enabled !== false,
    days,
    start: String(input.start || ""),
    end: String(input.end || ""),
  };
}

export async function getChatHours() {
  try {
    const doc = await CooperativeSetting.findOne().select("chatHours").lean();
    const h = doc?.chatHours;
    if (!h) return { ...DEFAULT_HOURS };
    return {
      enabled: h.enabled !== false,
      days: Array.isArray(h.days) ? h.days : DEFAULT_HOURS.days,
      start: validTime(h.start) ? h.start : DEFAULT_HOURS.start,
      end: validTime(h.end) ? h.end : DEFAULT_HOURS.end,
    };
  } catch {
    return { ...DEFAULT_HOURS };
  }
}

const lagosParts = (date) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { day: DAY_NAMES.indexOf(get("weekday")), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
};

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

const twelve = (t) => {
  const h = Number(t.slice(0, 2));
  const m = t.slice(3);
  return `${h % 12 || 12}${m === "00" ? "" : `:${m}`}${h < 12 ? "am" : "pm"}`;
};

function daysText(days) {
  if (!days.length) return "";
  if (days.length === 7) return "every day";
  const run = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (run && days.length > 2) return `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days[days.length - 1]]}`;
  return days.map((d) => DAY_NAMES[d]).join(", ");
}

/** What the member sees: { enabled, open, text } */
export function describeHours(hours, now = new Date()) {
  if (!hours.enabled || !hours.days.length) return { enabled: false, open: true, text: "" };
  const { day, minutes } = lagosParts(now);
  const open = hours.days.includes(day) && minutes >= toMinutes(hours.start) && minutes < toMinutes(hours.end);
  return {
    enabled: true,
    open,
    text: `We reply ${daysText(hours.days)}, ${twelve(hours.start)} to ${twelve(hours.end)}.`,
  };
}
