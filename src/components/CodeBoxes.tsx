import { Colors } from "@/constants/colors";
import { createThemedStyles } from "@/utils/createThemedStyles";
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef } from "react";
import { AppState, Platform, Pressable, Text, TextInput, View } from "react-native";

type Props = {
  value: string;
  onChange: (digits: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Fill the boxes from a 6-digit code found on the clipboard (e.g. after "Copy" in Gmail). */
  readClipboard?: boolean;
};

/**
 * Six code boxes backed by ONE hidden input, so typing, paste, the keyboard's
 * code suggestion (email/SMS autofill) and the clipboard all land in the same place.
 */
export function CodeBoxes({
  value,
  onChange,
  length = 6,
  disabled,
  autoFocus = true,
  readClipboard = true,
}: Props) {
  const inputRef = useRef<TextInput>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  const clean = (text: string) => text.replace(/\D/g, "").slice(0, length);

  // When the member comes back from their email app with the code copied, use it.
  useEffect(() => {
    if (!readClipboard || disabled) return undefined;
    let alive = true;
    const look = async () => {
      try {
        const text = (await Clipboard.getStringAsync()).trim();
        if (!alive || !/^\d+$/.test(text) || text.length !== length) return;
        if (latest.current.value === text) return;
        latest.current.onChange(text);
      } catch {
        // No clipboard access: typing still works.
      }
    };
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void look();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [readClipboard, disabled, length]);

  return (
    <Pressable onPress={() => inputRef.current?.focus()} style={styles.boxes} disabled={disabled}>
      {Array.from({ length }).map((_, index) => {
        const active = !disabled && index === Math.min(value.length, length - 1);
        return (
          <View key={index} style={[styles.box, active ? styles.boxActive : null]}>
            <Text style={styles.boxText}>{value[index] || ""}</Text>
          </View>
        );
      })}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(text) => onChange(clean(text))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === "android" ? "sms-otp" : "one-time-code"}
        importantForAutofill="yes"
        maxLength={length}
        autoFocus={autoFocus}
        editable={!disabled}
        caretHidden
        style={styles.hiddenInput}
      />
    </Pressable>
  );
}

const styles = createThemedStyles(() => ({
  boxes: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  box: {
    flex: 1,
    maxWidth: 52,
    height: 60,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  boxActive: { borderColor: Colors.primary, borderWidth: 2 },
  boxText: { fontSize: 24, fontWeight: "900", color: Colors.text },
  hiddenInput: { position: "absolute", width: "100%", height: "100%", opacity: 0 },
}));
