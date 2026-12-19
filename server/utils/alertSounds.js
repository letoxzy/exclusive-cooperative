// Keep this list in step with src/constants/alertSounds.ts in the mobile app.
// "silent" is what the app sends when the member switches alert sound off.

export const ALERT_SOUND_IDS = [
  "chime",
  "bell",
  "ding",
  "marimba",
  "crystal",
  "chirp",
  "pop",
  "beacon",
];

export const SILENT_ID = "silent";

export function isValidSoundId(id) {
  return id === SILENT_ID || ALERT_SOUND_IDS.includes(id);
}

// Android decides the sound from the notification channel, which the app
// creates once per sound. "chime" keeps the channel id older installs have.
const channelIdFor = (id) =>
  id === "chime" ? "exclusive-chime-v1" : `exclusive-alert-${id}-v1`;

/**
 * Channel + sound fields for one device's push message.
 * Devices that never chose a sound (older app versions) keep the old behaviour.
 */
export function pushSoundFor(soundId, platform) {
  if (!soundId || !isValidSoundId(soundId)) {
    return { channelId: "exclusive-chime-v1", sound: "default" };
  }
  if (soundId === SILENT_ID) {
    return { channelId: "exclusive-silent-v1", sound: null };
  }
  return {
    channelId: channelIdFor(soundId),
    // iOS plays a bundled file by name; Android ignores this and uses the channel.
    sound: platform === "ios" ? `${soundId}.wav` : "default",
  };
}
