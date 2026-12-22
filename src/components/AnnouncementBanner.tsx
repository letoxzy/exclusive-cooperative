import { Colors } from "@/constants/colors";
import { useAuth } from "@/context/AuthContext";
import { loadActiveNotice, Notice } from "@/services/extras";
import { createThemedStyles } from "@/utils/createThemedStyles";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

const KEY = "dismissed-notice-id";

/** A notice from the office, shown on Home until it expires or the member closes it. */
export function AnnouncementBanner() {
  const { user } = useAuth();
  const [notice, setNotice] = useState<Notice | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (!user) return undefined;
      (async () => {
        try {
          const n = await loadActiveNotice();
          if (!alive) return;
          let dismissed: string | null = null;
          try {
            dismissed = await SecureStore.getItemAsync(KEY);
          } catch {
            // Not being able to read it just means the notice shows again.
          }
          setNotice(n && n.id !== dismissed ? n : null);
        } catch {
          // The banner is a bonus: never show an error for it.
        }
      })();
      return () => {
        alive = false;
      };
    }, [user]),
  );

  if (!notice) return null;

  const close = async () => {
    const id = notice.id;
    setNotice(null);
    try {
      await SecureStore.setItemAsync(KEY, id);
    } catch {
      // ignore
    }
  };

  return (
    <View style={styles.card} accessibilityRole="alert">
      <View style={styles.icon}>
        <Ionicons name="megaphone-outline" size={18} color={Colors.primary} />
      </View>
      <View style={styles.text}>
        <Text style={styles.kicker}>Notice from the office</Text>
        <Text style={styles.title}>{notice.title}</Text>
        <Text style={styles.body}>{notice.body}</Text>
      </View>
      <Pressable
        onPress={() => void close()}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Dismiss notice"
      >
        <Ionicons name="close" size={18} color={Colors.muted} />
      </Pressable>
    </View>
  );
}

const styles = createThemedStyles(() => ({
  card: {
    marginHorizontal: 20,
    marginTop: 12,
    marginBottom: 16,
    padding: 14,
    borderRadius: 18,
    backgroundColor: Colors.primaryLight,
    borderWidth: 1,
    borderColor: Colors.border,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: Colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1 },
  kicker: {
    fontSize: 10,
    fontWeight: "900",
    color: Colors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  title: { marginTop: 3, fontSize: 14, fontWeight: "900", color: Colors.text },
  body: { marginTop: 3, fontSize: 12, lineHeight: 18, color: Colors.text },
}));
