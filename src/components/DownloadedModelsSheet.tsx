import { useCallback, useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { deleteDownloadedModel, getDownloadedModels, type AssistantChoice, type DownloadedModel } from "@/ai/downloaded-models";
import { VisionBadge } from "@/components/VisionBadge";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { formatBytes } from "@/utils/download-format";

/** Read when needed, so a check never uses a choice from before the sheet opened. */
export function currentAssistantChoice(): AssistantChoice {
  const { selectedTier, tierModelIds } = useSettingsStore.getState();
  return { selectedTier, tierModelIds };
}

interface Props {
  visible: boolean;
  onClose: () => void;
  /** A model was deleted, so lists that show what's downloaded need refreshing. */
  onDeleted?: () => void;
}

/** The models on the phone and their sizes, with Delete for each one that isn't in use. */
export function DownloadedModelsSheet({ visible, onClose, onDeleted }: Props) {
  const [models, setModels] = useState<DownloadedModel[] | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setModels(await getDownloadedModels(currentAssistantChoice()));
    } catch (err) {
      console.warn("[OfflineMate] Could not list downloaded models:", err);
      setModels([]);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timeoutId = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timeoutId);
  }, [visible, refresh]);

  const remove = async (model: DownloadedModel) => {
    if (useChatStore.getState().isLoading) {
      Alert.alert("Still answering", "Wait for the reply to finish, then try again.");
      return;
    }
    setDeletingId(model.id);
    try {
      if (!(await deleteDownloadedModel(model.id, currentAssistantChoice()))) {
        Alert.alert("Can't delete this model", "It's in use right now. Choose another model first.");
      }
    } catch (err) {
      console.warn("[OfflineMate] Could not delete model:", err);
      Alert.alert("Couldn't delete the model", "Close OfflineMate, open it again and try once more.");
    } finally {
      setDeletingId(null);
      await refresh();
      onDeleted?.();
    }
  };

  const confirmRemove = (model: DownloadedModel) => {
    Alert.alert(
      `Delete ${model.name}?`,
      `This frees about ${formatBytes(model.bytes)}. Your chats and notes stay. To use this model again, you'll need to download it again.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => void remove(model) },
      ],
    );
  };

  const total = (models ?? []).reduce((sum, model) => sum + model.bytes, 0);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            Downloaded models
          </Text>
          <Text style={styles.hint}>
            {models === null
              ? "Checking your phone…"
              : models.length === 0
                ? "No models on this phone."
                : `Using ${formatBytes(total)}. Delete the ones you don't need to free up space. The one in use stays.`}
          </Text>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
            {(models ?? []).map((model) => (
              <View key={model.id} style={styles.row}>
                <View style={styles.rowText}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name}>{model.name}</Text>
                    {model.supportsVision ? <VisionBadge size={14} /> : null}
                  </View>
                  <Text style={styles.meta}>
                    {formatBytes(model.bytes)} · {model.sizes}
                  </Text>
                </View>
                {model.inUse ? (
                  <Text style={styles.inUse}>In use</Text>
                ) : (
                  <Pressable
                    style={[styles.delete, deletingId !== null && styles.disabled]}
                    onPress={() => confirmRemove(model)}
                    disabled={deletingId !== null}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${model.name}, ${formatBytes(model.bytes)}`}
                  >
                    <Text style={styles.deleteText}>{deletingId === model.id ? "Deleting…" : "Delete"}</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </ScrollView>
          <Pressable style={styles.done} onPress={onClose} accessibilityRole="button">
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "85%",
    backgroundColor: "#0f172a",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#1f2937",
    padding: 16,
    gap: 10,
  },
  title: { color: "#e5e7eb", fontSize: 18, fontWeight: "700" },
  hint: { color: "#9ca3af", fontSize: 13, lineHeight: 19 },
  scroll: { flexShrink: 1 },
  list: { gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 10,
    padding: 12,
  },
  rowText: { flex: 1, gap: 4 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { color: "#e5e7eb", fontWeight: "700", flexShrink: 1 },
  meta: { color: "#9ca3af", fontSize: 12 },
  inUse: { color: "#86efac", fontWeight: "600", fontSize: 13 },
  // 44 pt tall, the smallest comfortable tap target.
  delete: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: "#1f2937",
  },
  deleteText: { color: "#fca5a5", fontWeight: "700" },
  disabled: { opacity: 0.6 },
  done: { backgroundColor: "#2563eb", borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  doneText: { color: "#f9fafb", fontWeight: "700" },
});
