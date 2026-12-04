import { memo, useRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Swipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { ChatConversation } from "@/types/assistant";
import { formatChatTime } from "@/utils/chat-time";

/** How far a row must be dragged right-to-left before it opens Delete instead of the list scrolling. */
const SWIPE_START_PX = 30;
/** Larger than any screen, so a left-to-right drag never starts a swipe. */
const SWIPE_NEVER = 100000;

type Props = {
  conversation: ChatConversation;
  active: boolean;
  /** Shows the rename box. Only one row has it at a time. */
  renaming: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onStartRename: (id: string) => void;
  /** Called once, with the new title, when the rename box closes. */
  onFinishRename: (id: string, title: string) => void;
};

/**
 * A chat on the Chats screen. It's memoized, so opening a chat redraws only the two rows whose highlight
 * changes. Keep the callbacks the same between draws, or every row is drawn again.
 */
export const ChatListRow = memo(function ChatListRow({
  conversation,
  active,
  renaming,
  onOpen,
  onDelete,
  onStartRename,
  onFinishRename,
}: Props) {
  const { id, updatedAt } = conversation;
  const title = conversation.title || "Untitled chat";

  return (
    <Swipeable
      overshootRight={false}
      // Scrolling the list comes first. Nothing opens to the left, so a left-to-right drag never takes the
      // touch, and a right-to-left one only after 30 px. With the defaults (10 px either way), a quick thumb
      // flick that drifted sideways was taken by the row and the list didn't move.
      dragOffsetFromLeft={SWIPE_NEVER}
      dragOffsetFromRight={-SWIPE_START_PX}
      renderRightActions={() => (
        <View style={styles.swipeActionWrap}>
          <Pressable style={styles.swipeDeleteBtn} onPress={() => onDelete(id)}>
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        </View>
      )}
    >
      <Pressable
        style={[styles.row, active && styles.rowActive]}
        onPress={() => onOpen(id)}
        accessibilityState={{ selected: active }}
      >
        <View style={styles.rowMain}>
          <Text style={[styles.rowTitle, active && styles.rowTitleActive]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.rowTime}>{formatChatTime(updatedAt)}</Text>
        </View>
        {renaming ? (
          <RenameBox title={conversation.title} onFinish={(next) => onFinishRename(id, next)} />
        ) : null}
        <View style={styles.rowActions}>
          <Pressable
            style={styles.renameBtn}
            onPress={() => onStartRename(id)}
            disabled={renaming}
            accessibilityRole="button"
            accessibilityLabel={`Rename chat ${title}`}
            hitSlop={6}
          >
            <Text style={[styles.renameText, renaming && styles.renameTextDisabled]}>Rename</Text>
          </Pressable>
          <Pressable
            style={styles.inlineDeleteBtn}
            onPress={() => onDelete(id)}
            accessibilityRole="button"
            accessibilityLabel={`Delete chat ${title}`}
            hitSlop={6}
          >
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        </View>
      </Pressable>
    </Swipeable>
  );
});

/** Saves when you press Done or tap somewhere else. Both can happen, so it finishes only once. */
function RenameBox({ title, onFinish }: { title: string; onFinish: (title: string) => void }) {
  const text = useRef(title);
  const finished = useRef(false);
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onFinish(text.current);
  };
  return (
    <TextInput
      style={styles.renameInput}
      defaultValue={title}
      placeholder="Chat title"
      placeholderTextColor="#6b7280"
      accessibilityLabel="Chat title"
      autoFocus
      selectTextOnFocus
      returnKeyType="done"
      onChangeText={(next) => {
        text.current = next;
      }}
      onSubmitEditing={finish}
      onBlur={finish}
    />
  );
}

const styles = StyleSheet.create({
  swipeActionWrap: { justifyContent: "center", alignItems: "flex-end" },
  swipeDeleteBtn: {
    height: "100%",
    minWidth: 94,
    borderRadius: 10,
    backgroundColor: "#7f1d1d",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  row: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  rowActive: { borderColor: "#60a5fa" },
  rowMain: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  rowTitle: { color: "#e5e7eb", fontSize: 14, fontWeight: "700", flex: 1 },
  rowTitleActive: { color: "#bfdbfe" },
  rowTime: { color: "#9ca3af", fontSize: 11 },
  renameInput: {
    color: "#e5e7eb",
    backgroundColor: "#0f172a",
    borderWidth: 1,
    borderColor: "#60a5fa",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  rowActions: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8 },
  renameBtn: {
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  renameText: { color: "#93c5fd", fontWeight: "700", fontSize: 12 },
  renameTextDisabled: { color: "#4b5563" },
  inlineDeleteBtn: { backgroundColor: "#7f1d1d", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  deleteText: { color: "#fecaca", fontWeight: "700", fontSize: 12 },
});
