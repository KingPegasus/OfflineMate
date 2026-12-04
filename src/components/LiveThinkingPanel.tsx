import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { TYPING_DOT_COLOR, TypingDots } from "@/components/TypingDots";

type Props = {
  visible: boolean;
  lines: string[];
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Still thinking (no answer yet): the gold dots show beside the title. */
  active?: boolean;
};

/** While thinking, only the latest steps show, so a long one doesn't push the chat off the screen. */
export const LIVE_THINKING_LINES = 4;

export function LiveThinkingPanel({ visible, lines, expanded, onToggleExpanded, active = true }: Props) {
  if (!visible) return null;
  const shown = lines.slice(-LIVE_THINKING_LINES);

  return (
    <View style={styles.root}>
      <TouchableOpacity
        style={styles.header}
        activeOpacity={0.8}
        onPress={onToggleExpanded}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={expanded ? "Thinking. Hide the steps" : "Thinking. Show the steps"}
      >
        <View style={styles.titleRow}>
          <Text style={styles.title}>{active ? "Thinking" : "Thought it through"}</Text>
          {active ? <TypingDots size={6} /> : null}
        </View>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={16} color="#9ca3af" />
      </TouchableOpacity>
      {expanded && shown.length > 0 ? (
        <View style={styles.body}>
          {lines.length > shown.length ? <Text style={styles.more}>…</Text> : null}
          {shown.map((step, idx) => (
            <Text key={`${lines.length - shown.length + idx}-${step}`} style={styles.line}>
              {step}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    backgroundColor: "#0f172a",
    borderWidth: 1,
    borderColor: "#243041",
    borderLeftWidth: 3,
    borderLeftColor: TYPING_DOT_COLOR,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    minWidth: 180,
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: "#e5e7eb", fontSize: 13, fontWeight: "700" },
  body: { marginTop: 8, gap: 4 },
  more: { color: "#6b7280", fontSize: 12 },
  line: { color: "#9ca3af", fontSize: 13, lineHeight: 18, fontStyle: "italic" },
});
