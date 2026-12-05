import { memo, useState } from "react";
import { Alert, Image, Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { MarkdownText } from "@/components/MarkdownText";
import { meetingServiceFor } from "@/tools/meeting-link";
import { openCalendarApp } from "@/native/calendar-app";
import { isCalendarAppUrl } from "@/tools/event-delete";
import { isSafeWebUrl } from "@/tools/web-results";
import type { IncompleteReason, MessageLink } from "@/types/assistant";
import { formatTokPerSec, hasMeasuredTokPerSec } from "@/utils/tok-per-sec";

interface Props {
  role: "user" | "assistant" | "system";
  content: string;
  thinking?: string[];
  /** Assistant replies: generation speed (null shows "n/a"); undefined hides the line. */
  tokensPerSecond?: number | null;
  /** User messages: gallery image sent with the prompt. */
  imageUri?: string;
  /** Assistant replies: buttons such as "Join Google Meet" or "Open bbc.co.uk". */
  links?: MessageLink[];
  /** Assistant replies that ended early: shows why under the text. */
  incomplete?: IncompleteReason;
}

/** Kept out of the message text, so it's never copied, read aloud or sent to the model. */
const INCOMPLETE_NOTES: Record<IncompleteReason, string> = {
  stopped: "This reply was stopped early, so it isn't complete.",
  repeating: "The assistant started repeating itself, so this reply was stopped and isn't complete.",
  "cut-off": "The assistant stopped before finishing, so this reply isn't complete. Ask again to get a full answer.",
};

/** Meetings on known services, secure pages from a web search, and the phone's Calendar app. */
function canOpen(link: MessageLink): boolean {
  if (link.kind === "calendar") return isCalendarAppUrl(link.url);
  return link.kind === "web" ? isSafeWebUrl(link.url) : meetingServiceFor(link.url) !== null;
}

const LINK_ICON = { web: "open-outline", calendar: "calendar-outline", meeting: "videocam-outline" } as const;
const LINK_HINT = {
  web: "Opens the page in your browser. Long-press to copy the link.",
  calendar: "Opens your Calendar app.",
  meeting: "Opens the meeting. Long-press to copy the link.",
} as const;

/** Opens a meeting in its app (Zoom, Teams, Meet) or the browser, or a web page. Checked again here: messages are stored. */
async function openLink(link: MessageLink) {
  if (!canOpen(link)) return;
  if (link.kind === "calendar") {
    if (!(await openCalendarApp())) Alert.alert("Couldn't open Calendar", "Open your Calendar app from the home screen.");
    return;
  }
  try {
    await Linking.openURL(link.url);
  } catch {
    Alert.alert(
      link.kind === "web" ? "Couldn't open the page" : "Couldn't open the meeting",
      "Long-press the button to copy the link instead.",
    );
  }
}

/** Memoized, so earlier messages aren't drawn again for each new piece of a reply. */
export const ChatBubble = memo(function ChatBubble({
  role,
  content,
  thinking,
  tokensPerSecond,
  imageUri,
  links,
  incomplete,
}: Props) {
  const isUser = role === "user";
  const isAssistant = role === "assistant";
  const [isThinkingOpen, setIsThinkingOpen] = useState(false);
  const [copyLabel, setCopyLabel] = useState("Copy");

  const hasThinking = !!thinking && thinking.length > 0;

  const copyResponse = async () => {
    await Clipboard.setStringAsync(content);
    setCopyLabel("Copied");
    setTimeout(() => setCopyLabel("Copy"), 1200);
  };

  return (
    <View style={[styles.row, isUser ? styles.userRow : styles.assistantRow]}>
      <View style={[styles.bubble, isUser ? styles.user : styles.assistant]}>
        {isAssistant && hasThinking ? (
          <View style={styles.thinkingWrap}>
            <TouchableOpacity
              style={styles.thinkingHeader}
              onPress={() => setIsThinkingOpen((v) => !v)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ expanded: isThinkingOpen }}
              accessibilityLabel={isThinkingOpen ? "Hide how it thought this through" : "Show how it thought this through"}
            >
              <Text style={styles.thinkingTitle}>How it thought this through</Text>
              <Ionicons name={isThinkingOpen ? "chevron-up" : "chevron-down"} size={16} color="#9ca3af" />
            </TouchableOpacity>
            {isThinkingOpen ? (
              <View style={styles.thinkingBody}>
                {thinking.map((step, idx) => (
                  <Text key={`${idx}-${step}`} style={styles.thinkingText}>
                    {step}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        {imageUri ? (
          <Image
            source={{ uri: imageUri }}
            style={styles.image}
            resizeMode="cover"
            accessibilityLabel="Attached image"
          />
        ) : null}
        <MarkdownText text={content} style={styles.text} boldStyle={styles.textBold} />
        {isAssistant && incomplete ? (
          <View style={styles.incomplete}>
            <Ionicons name="alert-circle-outline" size={16} color="#fbbf24" />
            <Text style={styles.incompleteText}>{INCOMPLETE_NOTES[incomplete]}</Text>
          </View>
        ) : null}
        {isAssistant && hasMeasuredTokPerSec(tokensPerSecond) ? (
          <Text style={styles.metric}>{formatTokPerSec(tokensPerSecond)}</Text>
        ) : null}
        {isAssistant && links?.length ? (
          <View style={styles.links}>
            {links
              .filter(canOpen)
              .map((l) => (
                <TouchableOpacity
                  key={l.url}
                  style={styles.linkBtn}
                  onPress={() => void openLink(l)}
                  onLongPress={
                    l.kind === "calendar"
                      ? undefined
                      : () => {
                          void Clipboard.setStringAsync(l.url);
                          Alert.alert("Link copied", l.url);
                        }
                  }
                  accessibilityRole={l.kind === "calendar" ? "button" : "link"}
                  accessibilityLabel={l.label}
                  accessibilityHint={LINK_HINT[l.kind ?? "meeting"]}
                >
                  <Ionicons name={LINK_ICON[l.kind ?? "meeting"]} size={18} color="#f9fafb" />
                  <Text style={styles.linkText} numberOfLines={1}>
                    {l.label}
                  </Text>
                </TouchableOpacity>
              ))}
          </View>
        ) : null}
        {isAssistant ? (
          <View style={styles.actions}>
            <TouchableOpacity style={styles.copyBtn} onPress={() => void copyResponse()}>
              <Text style={styles.copyText}>{copyLabel}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { marginBottom: 8, width: "100%" },
  image: { width: 200, height: 200, borderRadius: 10, marginBottom: 6, backgroundColor: "#0f172a" },
  userRow: { alignItems: "flex-end" },
  assistantRow: { alignItems: "flex-start" },
  bubble: { maxWidth: "85%", borderRadius: 12, padding: 10 },
  user: { backgroundColor: "#2563eb" },
  assistant: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1f2937",
    maxWidth: "100%",
    alignSelf: "stretch",
  },
  text: { color: "#e5e7eb", lineHeight: 24 },
  textBold: { fontWeight: "700", color: "#f3f4f6" },
  incomplete: { flexDirection: "row", alignItems: "flex-start", gap: 6, marginTop: 8 },
  incompleteText: { flex: 1, color: "#fbbf24", fontSize: 13, lineHeight: 18 },
  metric: { color: "#9ca3af", fontSize: 12, marginTop: 8 },
  thinkingWrap: {
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#243041",
    borderLeftWidth: 3,
    borderLeftColor: "#ffcf3f",
    borderRadius: 10,
    backgroundColor: "#0f172a",
  },
  thinkingHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  thinkingTitle: { color: "#e5e7eb", fontWeight: "600", fontSize: 13 },
  thinkingBody: {
    borderTopWidth: 1,
    borderTopColor: "#243041",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  thinkingText: { color: "#9ca3af", fontSize: 13, lineHeight: 18, fontStyle: "italic" },
  links: { marginTop: 10, gap: 8, alignItems: "flex-start" },
  linkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "100%",
    backgroundColor: "#2563eb",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  linkText: { color: "#f9fafb", fontWeight: "700", fontSize: 15, flexShrink: 1 },
  actions: {
    marginTop: 8,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  copyBtn: {
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  copyText: {
    color: "#93c5fd",
    fontSize: 12,
    fontWeight: "600",
  },
});

