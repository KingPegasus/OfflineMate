import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export type PhotoSource = "camera" | "photos";

const CHOICES: { source: PhotoSource; label: string; icon: "camera-outline" | "images-outline" }[] = [
  { source: "camera", label: "Take a photo", icon: "camera-outline" },
  { source: "photos", label: "Choose from your photos", icon: "images-outline" },
];

/**
 * "Add a photo": the camera or the phone's photos, from the bottom of the screen. Mount it only while it's open; it
 * calls `onClose`, then `onPick` once it has closed. iOS ignores a camera or photo picker opened while this sheet is
 * still closing (Choose from your photos did nothing), so there it waits for the sheet's `onDismiss`.
 */
export function PhotoSourceSheet({ onPick, onClose }: { onPick: (source: PhotoSource) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(true);
  const picked = useRef<PhotoSource | null>(null);
  const finish = () => {
    const source = picked.current;
    picked.current = null;
    onClose();
    if (source) onPick(source);
  };
  const choose = (source: PhotoSource) => {
    picked.current = source;
    if (Platform.OS === "ios") setVisible(false);
    else finish();
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
      onDismiss={Platform.OS === "ios" ? finish : undefined}
    >
      {/* Not accessible themselves: on iOS an accessible parent hides its buttons from VoiceOver. Cancel closes it. */}
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false}>
        <Pressable style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]} onPress={() => undefined} accessible={false}>
          <Text style={styles.title}>Add a photo</Text>
          {CHOICES.map((c) => (
            <Pressable
              key={c.source}
              style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
              onPress={() => choose(c.source)}
              accessibilityRole="button"
              // Without it, the icon's character is read as part of the name.
              accessibilityLabel={c.label}
            >
              <Ionicons name={c.icon} size={24} color="#93c5fd" />
              <Text style={styles.label}>{c.label}</Text>
            </Pressable>
          ))}
          <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end", alignItems: "center" },
  sheet: {
    width: "100%",
    maxWidth: 520,
    backgroundColor: "#0f172a",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderColor: "#1f2937",
    padding: 16,
    gap: 10,
  },
  title: { color: "#f9fafb", fontSize: 17, fontWeight: "700", marginBottom: 2 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1f2937",
    backgroundColor: "#111827",
  },
  pressed: { backgroundColor: "#1f2937" },
  label: { flex: 1, color: "#e5e7eb", fontSize: 16, fontWeight: "600" },
  cancel: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: "#374151" },
  cancelText: { color: "#cbd5e1", fontWeight: "700" },
});
