import User from "../models/User.js";
import { pushSoundFor } from "./alertSounds.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";

// Expo reports uninstalled/expired devices in a receipt a few minutes after
// sending, so check once after this delay.
const RECEIPT_DELAY_MS = 20 * 60 * 1000;

function isExpoPushToken(token) {
  return (
    typeof token === "string" &&
    (token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken["))
  );
}

const isDeadDevice = (result) =>
  result?.status === "error" && result?.details?.error === "DeviceNotRegistered";

// A token that Expo says no longer belongs to a working app install is
// removed so it is not sent to again.
async function removeDeadToken(userId, token) {
  if (!userId || !token) return;
  try {
    await User.updateOne({ _id: userId }, { $pull: { pushTokens: { token } } });
    console.log("Removed unregistered push token for user", String(userId));
  } catch (error) {
    console.error("Could not remove stale push token:", error);
  }
}

function scheduleReceiptCheck(pending) {
  if (!pending.length) return;
  const timer = setTimeout(async () => {
    try {
      const response = await fetch(EXPO_RECEIPTS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: pending.map((item) => item.ticketId) }),
      });
      if (!response.ok) return;
      const receipts = (await response.json())?.data || {};
      for (const item of pending) {
        if (isDeadDevice(receipts[item.ticketId])) {
          await removeDeadToken(item.userId, item.token);
        }
      }
    } catch (error) {
      console.error("Expo receipt check failed:", error);
    }
  }, RECEIPT_DELAY_MS);
  // Never keep the server from shutting down just for this check.
  timer.unref?.();
}

export async function sendPushNotification(user, { title, body, data = {} }) {
  const devices = (user?.pushTokens || []).filter((item) =>
    isExpoPushToken(item?.token),
  );

  if (!devices.length) {
    console.warn(`No registered push token for user ${user?._id || user?.email || "unknown"}.`);
    return { sent: 0 };
  }

  // Each device is sent the alert sound its owner chose in the app.
  const messages = devices.map((device) => {
    const { channelId, sound } = pushSoundFor(device.soundId, device.platform);
    return { to: device.token, sound, title, body, data, channelId };
  });

  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(messages),
    });

    const resultText = await response.text();

    if (!response.ok) {
      console.error("Expo push notification failed:", response.status, resultText);
      return { sent: 0 };
    }

    // Tickets come back in the same order as the messages sent.
    const pending = [];
    try {
      const tickets = JSON.parse(resultText)?.data || [];
      tickets.forEach((ticket, index) => {
        const device = devices[index];
        if (!device) return;
        if (isDeadDevice(ticket)) {
          void removeDeadToken(user._id, device.token);
        } else if (ticket?.status === "error") {
          console.error("Expo push ticket error:", ticket.message || ticket.details);
        } else if (ticket?.id) {
          pending.push({ ticketId: ticket.id, userId: user._id, token: device.token });
        }
      });
    } catch {
      // An unreadable response is not worth failing the notification for.
    }
    scheduleReceiptCheck(pending);

    return { sent: devices.length, result: resultText };
  } catch (error) {
    console.error("Expo push notification error:", error);
    return { sent: 0 };
  }
}
