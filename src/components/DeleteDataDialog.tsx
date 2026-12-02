import { useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { clearImportantMemories, countImportantMemories } from "@/context/long-term-memory";
import { countNotes, deleteAllNotes } from "@/db/notes-repository";
import { backupsSupported } from "@/native/backup-files";
import { useBackupStore } from "@/stores/backup-store";
import { useChatStore } from "@/stores/chat-store";
import { DIALOG_MAX_WIDTH } from "@/utils/layout";
import { confirmDeletion, DEFAULT_SELECTION, describeDeletion, type DeleteCounts, type DeleteSelection } from "@/utils/delete-data";

function safe(count: () => number) {
  try {
    return count();
  } catch {
    return 0;
  }
}

function Check({ label, count, value, onChange }: { label: string; count: number; value: boolean; onChange: (v: boolean) => void }) {
  const empty = count === 0;
  return (
    <Pressable
      style={styles.check}
      onPress={() => onChange(!value)}
      disabled={empty}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value && !empty, disabled: empty }}
      accessibilityLabel={`${label}, ${count}`}
    >
      <Ionicons name={value && !empty ? "checkbox" : "square-outline"} size={24} color={empty ? "#4b5563" : "#93c5fd"} />
      <Text style={[styles.checkLabel, empty && styles.dim]}>{label}</Text>
      <Text style={[styles.count, empty && styles.dim]}>{count}</Text>
    </Pressable>
  );
}

/**
 * Settings → Delete data: chats, memories and notes, each on its own. Models, settings and backup files stay.
 * Mount it only while it's open, so counts and choices start fresh.
 */
export function DeleteDataDialog({ onClose }: { onClose: (deleted: boolean) => void }) {
  const clearChats = useChatStore((s) => s.clearAllConversations);
  const hasBackup = useBackupStore((s) => s.backup !== null);
  const [counts] = useState<DeleteCounts>(() => ({
    chats: useChatStore.getState().conversations.length,
    memories: safe(countImportantMemories),
    notes: safe(countNotes),
  }));
  const [selection, setSelection] = useState<DeleteSelection>(DEFAULT_SELECTION);
  const what = describeDeletion(selection, counts);
  const set = (key: keyof DeleteSelection) => (value: boolean) => setSelection((s) => ({ ...s, [key]: value }));

  const remove = () => {
    try {
      if (selection.chats) clearChats();
      if (selection.memories) clearImportantMemories();
      if (selection.notes) deleteAllNotes();
    } catch (e) {
      console.warn("[OfflineMate] Deleting data failed:", e);
      Alert.alert("Not all deleted", "Something went wrong. Try again.");
    }
    onClose(true);
  };

  const confirm = () =>
    Alert.alert("Delete data?", confirmDeletion(what, !backupsSupported() ? "unavailable" : hasBackup ? "set-up" : "none"), [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);

  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => onClose(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Delete data</Text>
          <Check label="Chats" count={counts.chats} value={selection.chats} onChange={set("chats")} />
          <Check label="Memories" count={counts.memories} value={selection.memories} onChange={set("memories")} />
          <Check label="Notes" count={counts.notes} value={selection.notes} onChange={set("notes")} />
          <View style={styles.buttons}>
            <Pressable style={styles.secondary} onPress={() => onClose(false)} accessibilityRole="button">
              <Text style={styles.secondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.danger, !what && styles.disabled]}
              onPress={confirm}
              disabled={!what}
              accessibilityRole="button"
            >
              <Text style={styles.dangerText}>Delete</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", alignItems: "center", padding: 16 },
  card: { width: "100%", maxWidth: DIALOG_MAX_WIDTH, backgroundColor: "#0f172a", borderWidth: 1, borderColor: "#1f2937", borderRadius: 12, padding: 16, gap: 6 },
  title: { color: "#e5e7eb", fontSize: 18, fontWeight: "700", marginBottom: 6 },
  check: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  checkLabel: { flex: 1, color: "#e5e7eb", fontSize: 15, fontWeight: "600" },
  count: { color: "#9ca3af", fontSize: 15 },
  dim: { color: "#4b5563" },
  buttons: { flexDirection: "row", gap: 10, marginTop: 10 },
  secondary: { flex: 1, borderWidth: 1, borderColor: "#374151", borderRadius: 10, alignItems: "center", minHeight: 48, justifyContent: "center" },
  secondaryText: { color: "#cbd5e1", fontWeight: "700" },
  danger: { flex: 1, borderWidth: 1, borderColor: "#7f1d1d", backgroundColor: "#1f1315", borderRadius: 10, alignItems: "center", minHeight: 48, justifyContent: "center" },
  dangerText: { color: "#fca5a5", fontWeight: "700" },
  disabled: { opacity: 0.4 },
});
