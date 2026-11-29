import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { aiModelsSupported } from "@/ai/ai-support";
import { getDownloadedModels, type DownloadedModel } from "@/ai/downloaded-models";
import { VisionBadge } from "@/components/VisionBadge";
import { currentAssistantChoice, useDeleteModel } from "@/hooks/useDeleteModel";
import { formatBytes } from "@/utils/download-format";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** A model was deleted, so lists that show what's downloaded need refreshing. */
  onDeleted?: () => void;
}

/**
 * Every size's downloaded models, with Delete for each one that isn't in use. Opened by the "Not enough
 * space" warning: the models to delete are often in another size than the one being downloaded, and
 * setup has no model picker with Delete. Also opened from Settings on phones that can't run any model.
 * Otherwise, models are deleted in Settings' model picker.
 */
export function DownloadedModelsSheet({ visible, onClose, onDeleted }: Props) {
  const [models, setModels] = useState<DownloadedModel[] | null>(null);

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

  const { deletingId, confirmDelete } = useDeleteModel(
    useCallback(async () => {
      await refresh();
      onDeleted?.();
    }, [refresh, onDeleted]),
  );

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
                : aiModelsSupported()
                  ? `Using ${formatBytes(total)}. Delete the ones you don't need to free up space. The one in use stays.`
                  : `Using ${formatBytes(total)}. They can't run on this phone, so you can delete them all.`}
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
                    onPress={() => confirmDelete(model)}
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
