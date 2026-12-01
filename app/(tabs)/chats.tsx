import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Alert, FlatList, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { ChatListRow } from "@/components/ChatListRow";
import { useChatStore } from "@/stores/chat-store";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { READABLE_MAX_WIDTH } from "@/utils/layout";

/** Space between the title being renamed and the keyboard. */
const RENAME_KEYBOARD_GAP = 24;

export default function ChatsScreen() {
  const router = useRouter();
  const { isWide } = useBreakpoint();
  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const renameConversation = useChatStore((s) => s.renameConversation);
  const createConversation = useChatStore((s) => s.createConversation);

  const sortedConversations = useMemo(
    () => [...conversations].sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations],
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);

  // The same functions every time, so rows that haven't changed aren't drawn again.
  const confirmDelete = useCallback(
    (conversationId: string) => {
      Alert.alert("Delete conversation", "Delete this chat permanently?", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteConversation(conversationId) },
      ]);
    },
    [deleteConversation],
  );
  const open = useCallback(
    (conversationId: string) => {
      selectConversation(conversationId);
      router.push("/chat");
    },
    [router, selectConversation],
  );
  const finishRename = useCallback(
    (conversationId: string, title: string) => {
      // Opening another row's rename box closes this one, so don't close the new one.
      setRenamingId((current) => (current === conversationId ? null : current));
      const unchanged =
        useChatStore.getState().conversations.find((c) => c.id === conversationId)?.title === title;
      // Renaming moves a chat to the top, so skip it when nothing changed.
      if (!unchanged) renameConversation(conversationId, title);
    },
    [renameConversation],
  );
  // Leaving by any route closes the keyboard, so the rename box loses focus and saves.
  useFocusEffect(useCallback(() => () => Keyboard.dismiss(), []));

  return (
    <SafeAreaView style={styles.root} edges={isWide ? ["bottom"] : []}>
      <View style={[styles.column, isWide && styles.columnWide]}>
        <View style={styles.header}>
          {/* The header above already says "Chats"; this row gets you back to the conversation. */}
          <Pressable
            style={styles.backBtn}
            onPress={() => router.navigate("/chat" as never)}
            accessibilityRole="button"
            accessibilityLabel="Back to chat"
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={20} color="#93c5fd" />
            <Text style={styles.backBtnText}>Back to chat</Text>
          </Pressable>
          <Pressable
            style={styles.newBtn}
            onPress={() => {
              createConversation("New chat");
              router.push("/chat");
            }}
          >
            <Text style={styles.newBtnText}>+ New</Text>
          </Pressable>
        </View>

        {/* Draws only the rows near the screen. Every chat used to be drawn, so the list slowed down as chats
            were added. */}
        <FlatList
          data={sortedConversations}
          keyExtractor={(conversation) => conversation.id}
          // Draws the rows again when these change.
          extraData={`${activeConversationId}|${renamingId}`}
          renderItem={({ item }) => (
            <ChatListRow
              conversation={item}
              active={item.id === activeConversationId}
              renaming={item.id === renamingId}
              onOpen={open}
              onDelete={confirmDelete}
              onStartRename={setRenamingId}
              onFinishRename={finishRename}
            />
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No chats yet</Text>
              <Text style={styles.emptyBody}>Start a new chat to create your first conversation.</Text>
            </View>
          }
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          // Otherwise the first tap only closes the keyboard.
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={5}
          // Scrolls the title being renamed above the keyboard, which covered chats low on the screen.
          renderScrollComponent={(props) => (
            <KeyboardAwareScrollView {...props} bottomOffset={RENAME_KEYBOARD_GAP} />
          )}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b1020", paddingHorizontal: 16, paddingTop: 12 },
  column: { flex: 1 },
  columnWide: { width: "100%", maxWidth: READABLE_MAX_WIDTH, alignSelf: "center" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#1f2937",
    backgroundColor: "#111827",
    borderRadius: 10,
    paddingVertical: 10,
    paddingLeft: 8,
    paddingRight: 14,
  },
  backBtnText: { color: "#93c5fd", fontWeight: "700", fontSize: 16 },
  newBtn: {
    backgroundColor: "#1d4ed8",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  newBtnText: { color: "#e5e7eb", fontWeight: "700" },
  list: { gap: 10, paddingTop: 12, paddingBottom: 24 },
  empty: {
    marginTop: 28,
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 12,
    padding: 16,
    gap: 6,
  },
  emptyTitle: { color: "#e5e7eb", fontWeight: "700" },
  emptyBody: { color: "#9ca3af" },
});
