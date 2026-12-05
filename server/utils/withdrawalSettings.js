import CooperativeSetting from "../models/CooperativeSetting.js";

/**
 * The office's two withdrawal limits, read from the cooperative settings:
 *
 *  - percent: the share of THIS month's contributions a member may withdraw
 *    (the monthly withdrawal limit). Default 40.
 *  - ussdDailyLimit: the most one member can withdraw by USSD in 24 hours.
 *    null means "not set by the office": the server falls back to the
 *    USSD_WITHDRAW_DAILY_LIMIT environment variable, then to the built-in
 *    default. 0 means the office switched the cap off on purpose.
 *
 * Every place that used to hard-code 40% reads it from here, so the member
 * app, the website, USSD and the office screens always agree.
 */

export const DEFAULT_WITHDRAWABLE_PERCENT = 40;
export const MIN_WITHDRAWABLE_PERCENT = 1;
export const MAX_WITHDRAWABLE_PERCENT = 100;
export const MAX_USSD_DAILY_LIMIT = 100000000;

const TTL_MS = 15 * 1000;
let cached = null;
let cachedAt = 0;

export function clearWithdrawalSettingsCache() {
  cached = null;
  cachedAt = 0;
}

function shape(doc) {
  const raw = Number(doc?.withdrawablePercentage);
  const percent =
    Number.isFinite(raw) && raw >= MIN_WITHDRAWABLE_PERCENT && raw <= MAX_WITHDRAWABLE_PERCENT
      ? raw
      : DEFAULT_WITHDRAWABLE_PERCENT;
  const daily = doc?.ussdDailyLimit;
  const ussdDailyLimit =
    daily !== null && daily !== undefined && Number.isFinite(Number(daily)) && Number(daily) >= 0
      ? Number(daily)
      : null;
  return {
    percent,
    fraction: percent / 100,
    // Rounded so 100 - 40 gives exactly 0.6 and not 0.6000000000000001.
    lockedFraction: Math.round((1 - percent / 100) * 10000) / 10000,
    ussdDailyLimit,
    updatedAt: doc?.withdrawalLimitsUpdatedAt || null,
    updatedByName: doc?.withdrawalLimitsUpdatedByName || "",
  };
}

export async function getWithdrawalSettings({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cachedAt < TTL_MS) return cached;
  try {
    const doc = await CooperativeSetting.findOne()
      .select(
        "withdrawablePercentage ussdDailyLimit withdrawalLimitsUpdatedAt withdrawalLimitsUpdatedByName",
      )
      .lean();
    cached = shape(doc);
    cachedAt = Date.now();
    return cached;
  } catch (err) {
    console.error("Could not read the withdrawal settings:", err);
    // Keep the last known value; never guess a higher limit.
    return cached || shape(null);
  }
}
