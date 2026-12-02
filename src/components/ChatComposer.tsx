import { Ionicons } from "@expo/vector-icons";
import {
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { VoiceButton } from "@/components/VoiceButton";

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  isLoading: boolean;
  canSubmit: boolean;
  onVoiceTranscript: (text: string) => void;
  /** Gallery image waiting to be sent with the next prompt. */
  attachedImageUri?: string | null;
  /** Opens "Add a photo" (camera or the phone's photos). */
  onAttachImage: () => void;
  onRemoveImage: () => void;
  /** Extra row style, e.g. a max width on tablets. */
  style?: StyleProp<ViewStyle>;
};

export function ChatComposer({
  value,
  onChangeText,
  onSend,
  onStop,
  isLoading,
  canSubmit,
  onVoiceTranscript,
  attachedImageUri,
  onAttachImage,
  onRemoveImage,
  style,
}: Props) {
  // Like most messaging apps, one button: the mic while there's nothing to send, Send once there is.
  const hasContent = value.trim().length > 0 || !!attachedImageUri;
  return (
    <View style={[styles.container, style]}>
      {attachedImageUri ? (
        <View style={styles.preview}>
          <Image source={{ uri: attachedImageUri }} style={styles.previewImage} accessibilityLabel="Image to send" />
          <Text style={styles.previewHint} numberOfLines={2}>
            Image attached. Ask about it, or send to get a description.
          </Text>
          <TouchableOpacity
            style={styles.removeButton}
            onPress={onRemoveImage}
            accessibilityRole="button"
            accessibilityLabel="Remove image"
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color="#e5e7eb" />
          </TouchableOpacity>
        </View>
      ) : null}
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.attachButton}
          onPress={onAttachImage}
          disabled={isLoading}
          accessibilityRole="button"
          accessibilityLabel="Add a photo"
        >
          <Ionicons name="image-outline" size={22} color={isLoading ? "#4b5563" : "#93c5fd"} />
        </TouchableOpacity>
        <TextInput
          placeholder={attachedImageUri ? "Ask about this image..." : "Ask OfflineMate..."}
          placeholderTextColor="#6b7280"
          value={value}
          onChangeText={onChangeText}
          style={styles.input}
          multiline
        />
        {isLoading ? (
          <TouchableOpacity
            style={styles.stopButton}
            onPress={onStop}
            accessibilityRole="button"
            accessibilityLabel="Stop"
          >
            <Text style={styles.stopText}>Stop</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.actionSlot}>
          {hasContent ? (
            <TouchableOpacity
              style={[styles.sendButton, !canSubmit && styles.sendButtonDisabled]}
              onPress={onSend}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityLabel="Send"
              accessibilityState={{ disabled: !canSubmit }}
            >
              <Ionicons name="send" size={19} color={canSubmit ? "#ffffff" : "#6b7280"} style={styles.sendIcon} />
            </TouchableOpacity>
          ) : (
            <VoiceButton onTranscript={onVoiceTranscript} />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderTopWidth: 1,
    borderTopColor: "#1f2937",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#0b1020",
    gap: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  preview: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#111827",
    borderRadius: 12,
    padding: 6,
  },
  previewImage: { width: 52, height: 52, borderRadius: 8, backgroundColor: "#0f172a" },
  previewHint: { flex: 1, color: "#9ca3af", fontSize: 12 },
  removeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#374151",
    alignItems: "center",
    justifyContent: "center",
  },
  attachButton: {
    width: 40,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  input: {
    flex: 1,
    minWidth: 0,
    color: "#e5e7eb",
    backgroundColor: "#111827",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxHeight: 100,
  },
  // Fixed size, so the bar doesn't change height when the mic (52 with its glow ring) becomes the send arrow (44).
  actionSlot: {
    width: 52,
    minWidth: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  sendButton: {
    backgroundColor: "#2563eb",
    borderRadius: 22,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    backgroundColor: "#1f2937",
  },
  // The arrow's point sits right of its middle; this centres it by eye.
  sendIcon: { marginLeft: 3 },
  stopButton: {
    backgroundColor: "#7f1d1d",
    borderRadius: 12,
    minWidth: 56,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  stopText: { color: "#fecaca", fontWeight: "700" },
});
