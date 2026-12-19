import User from "../models/User.js";
import Notification from "../models/Notification.js";
import { sendPushNotification } from "./pushNotification.js";
import { sendWebPushToUser } from "./webPush.js";
import { notifyMemberBySms } from "./smsNotify.js";
import { CATEGORY_OF_TYPE, pushAllowed } from "./notificationPrefs.js";

/**
 * Create the persistent in-app notification and send the same event
 * to the member's registered Expo devices.
 *
 * Push failures are intentionally non-fatal: the database notification
 * must still be created even when a device token is stale or Expo is
 * temporarily unavailable.
 *
 * The SMS copy (when enabled) is fire-and-forget for the same reason: it
 * can never delay or break the action that triggered the notification.
 */
export async function createNotificationAndPush({
  user,
  type,
  title,
  message,
  data,
}) {
  const notification = await Notification.create({
    user,
    type,
    title,
    message,
    ...(data !== undefined ? { data } : {}),
  });

  try {
    const member =
      user && typeof user === "object" && user.pushTokens
        ? user
        : await User.findById(user).select("pushTokens email fullName");

    // The in-app notification above is always kept; this only decides whether
    // the phone is also alerted. Read the preference fresh so a partially
    // loaded user object can never skip it.
    let wantsPush = true;
    if (member && CATEGORY_OF_TYPE[type]) {
      const prefsDoc = await User.findById(member._id || user)
        .select("notificationPrefs")
        .lean();
      wantsPush = pushAllowed(prefsDoc?.notificationPrefs, type);
    }

    if (member && wantsPush) {
      await sendPushNotification(member, {
        title,
        body: message,
        data: {
          type,
          ...(data || {}),
          // Lets the app open this exact notification when it is tapped.
          notificationId: String(notification._id),
        },
      });
    }
  } catch (pushError) {
    console.error("Push notification delivery failed:", pushError);
  }

  // Browser notifications for the website. Never throws, never blocks.
  void sendWebPushToUser(user, { type, title, body: message });

  // Not awaited on purpose. notifyMemberBySms never throws.
  notifyMemberBySms({ user, type, title, message, data });

  return notification;
}
