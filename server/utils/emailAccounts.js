/**
 * Several EmailJS accounts for the verification-code email.
 *
 * One free EmailJS account only sends 200 emails a month. Add up to four more
 * accounts on Render and the server will spread the codes between them, and
 * move on to the next account if one refuses to send (for example when its
 * monthly limit is used up).
 *
 * Account 1 is the one you already use:
 *   EMAILJS_OTP_SERVICE_ID / EMAILJS_OTP_PUBLIC_KEY / EMAILJS_OTP_PRIVATE_KEY /
 *   EMAILJS_OTP_TEMPLATE_ID (each falls back to the EMAILJS_* value if unset)
 *
 * Accounts 2 to 5 use the same names with the number after OTP:
 *   EMAILJS_OTP_2_SERVICE_ID, EMAILJS_OTP_2_PUBLIC_KEY, EMAILJS_OTP_2_PRIVATE_KEY,
 *   EMAILJS_OTP_2_TEMPLATE_ID   (all four are needed; the template must exist
 *   in that account, with the same variables)
 *
 * How often to switch to the next account:
 *   EMAILJS_ROTATE_EVERY   number of codes per account before moving on
 *                          (default 3; set 0 to only move on when one fails)
 */

const MAX_ACCOUNTS = 5;

export function getOtpAccounts(env = process.env) {
  const accounts = [];

  const first = {
    name: "account 1",
    serviceId: env.EMAILJS_OTP_SERVICE_ID || env.EMAILJS_SERVICE_ID,
    publicKey: env.EMAILJS_OTP_PUBLIC_KEY || env.EMAILJS_PUBLIC_KEY,
    privateKey: env.EMAILJS_OTP_PRIVATE_KEY || env.EMAILJS_PRIVATE_KEY,
    templateId: env.EMAILJS_OTP_TEMPLATE_ID,
  };
  if (first.serviceId && first.publicKey && first.templateId) accounts.push(first);

  for (let n = 2; n <= MAX_ACCOUNTS; n += 1) {
    const extra = {
      name: `account ${n}`,
      serviceId: env[`EMAILJS_OTP_${n}_SERVICE_ID`],
      publicKey: env[`EMAILJS_OTP_${n}_PUBLIC_KEY`],
      privateKey: env[`EMAILJS_OTP_${n}_PRIVATE_KEY`],
      templateId: env[`EMAILJS_OTP_${n}_TEMPLATE_ID`],
    };
    if (extra.serviceId && extra.publicKey && extra.templateId) accounts.push(extra);
  }
  return accounts;
}

// Which account gets the next code (kept in memory; it restarts with the server).
let current = 0;
let sentOnCurrent = 0;

function rotateEvery(env) {
  const value = Number(env.EMAILJS_ROTATE_EVERY);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 3;
}

async function sendOne(account, templateParams) {
  const body = {
    service_id: account.serviceId,
    template_id: account.templateId,
    user_id: account.publicKey,
    template_params: templateParams,
  };
  if (account.privateKey) body.accessToken = account.privateKey;

  const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error((await response.text()) || "Unable to send email");
  }
}

/**
 * Sends one verification email. Tries the account whose turn it is, then the
 * others in order. Throws only when every configured account failed.
 */
export async function sendOtpThroughAccounts(templateParams, env = process.env) {
  const accounts = getOtpAccounts(env);
  if (!accounts.length) {
    throw new Error("Login verification email is not configured");
  }

  const every = rotateEvery(env);
  if (accounts.length > 1 && every > 0 && sentOnCurrent >= every) {
    current = (current + 1) % accounts.length;
    sentOnCurrent = 0;
  }
  if (current >= accounts.length) current = 0;

  let lastError;
  for (let i = 0; i < accounts.length; i += 1) {
    const index = (current + i) % accounts.length;
    try {
      await sendOne(accounts[index], templateParams);
      if (index !== current) {
        current = index; // the first account failed: stay on the one that works
        sentOnCurrent = 0;
      }
      sentOnCurrent += 1;
      return;
    } catch (err) {
      lastError = err;
      console.error(`EmailJS ${accounts[index].name} could not send:`, err.message);
    }
  }
  throw lastError || new Error("Unable to send verification email");
}
