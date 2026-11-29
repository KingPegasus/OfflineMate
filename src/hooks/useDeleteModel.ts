import { useCallback, useState } from "react";
import { Alert } from "react-native";
import { aiModelsSupported } from "@/ai/ai-support";
import { deleteDownloadedModel, type AssistantChoice, type DownloadedModel } from "@/ai/downloaded-models";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { formatBytes } from "@/utils/download-format";

/** Read when needed, so a check never uses a choice from before the screen opened. */
export function currentAssistantChoice(): AssistantChoice {
  const { selectedTier, tierModelIds } = useSettingsStore.getState();
  return { selectedTier, tierModelIds };
}

/**
 * Asks, then deletes a downloaded model. Used by the model picker in Settings and by the list the
 * "Not enough space" warning opens. `onFinished` runs after every try, to check what's on the phone.
 */
export function useDeleteModel(onFinished: () => Promise<void>) {
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const remove = useCallback(
    async (model: DownloadedModel) => {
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
        // Stays "Deleting…" until the screen knows what's left, so nobody can pick the deleted model.
        await onFinished().catch((err) => console.warn("[OfflineMate] Checking models after a delete failed:", err));
        setDeletingId(null);
      }
    },
    [onFinished],
  );

  const confirmDelete = useCallback(
    (model: DownloadedModel) => {
      Alert.alert(
        `Delete ${model.name}?`,
        `This frees about ${formatBytes(model.bytes)}. Your chats and notes stay.` +
          (aiModelsSupported() ? " To use this model again, you'll need to download it again." : ""),
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: () => void remove(model) },
        ],
      );
    },
    [remove],
  );

  return { deletingId, confirmDelete };
}
