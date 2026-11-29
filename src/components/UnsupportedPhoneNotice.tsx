import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { UNSUPPORTED_PHONE_MESSAGE, UNSUPPORTED_PHONE_TITLE } from "@/ai/ai-support";

interface Props {
  action?: { label: string; onPress: () => void };
}

/** Shown instead of downloads and the message box on phones that can't run the AI models (`ai-support.ts`). */
export function UnsupportedPhoneNotice({ action }: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="information-circle-outline" size={24} color="#fcd34d" />
        <Text style={styles.title} accessibilityRole="header">
          {UNSUPPORTED_PHONE_TITLE}
        </Text>
      </View>
      <Text style={styles.body}>{UNSUPPORTED_PHONE_MESSAGE}</Text>
      {action ? (
        <Pressable style={styles.button} onPress={action.onPress} accessibilityRole="button">
          <Text style={styles.buttonText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#111827", borderWidth: 1, borderColor: "#1f2937", borderRadius: 12, padding: 16, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { color: "#f9fafb", fontSize: 17, fontWeight: "700", flex: 1 },
  body: { color: "#d1d5db", lineHeight: 21 },
  button: { backgroundColor: "#2563eb", borderRadius: 8, paddingVertical: 12, alignItems: "center", marginTop: 2 },
  buttonText: { color: "#f9fafb", fontWeight: "700" },
});
