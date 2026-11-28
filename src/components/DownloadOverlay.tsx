import { useEffect, useState } from "react";
import { Keyboard, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";
import { hasUsableAssistant } from "@/ai/model-manager";
import { ProgressBar } from "@/components/ProgressBar";
import { useDownloadStore, type ActiveDownload, type DownloadKind } from "@/stores/download-store";
import { useSettingsStore } from "@/stores/settings-store";

const TITLES: Record<DownloadKind, string> = {
  assistant: "Downloading your assistant",
  voice: "Downloading voice typing",
  notes: "Downloading notes search",
};

function cancelNote(kind: DownloadKind, hasAssistant: boolean): string {
  if (kind === "voice") return "If you cancel, you can still type. Hold the mic to download it later.";
  if (kind === "notes") return "If you cancel, your notes are still saved, but searching them may find less.";
  return hasAssistant
    ? "If you cancel, you can keep using the assistant already on your phone."
    : "If you cancel, you can try again or choose a smaller size.";
}

function DownloadCard({ download }: { download: ActiveDownload }) {
  const [hasAssistant, setHasAssistant] = useState(false);
  const waiting = useDownloadStore((s) => s.waitingForInternet);
  const pct = Math.round(download.progress * 100);

  useEffect(() => {
    // The keyboard would stay on top of the card, over the Cancel button.
    Keyboard.dismiss();
    let gone = false;
    hasUsableAssistant(useSettingsStore.getState().tierModelIds)
      .then((has) => {
        if (!gone) setHasAssistant(has);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [download.id]);

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            {TITLES[download.kind]}
          </Text>
          <Text style={styles.pct}>{pct}%</Text>
        </View>
        <ProgressBar progress={download.progress} />
        {waiting ? (
          <Text style={styles.waiting} accessibilityLiveRegion="polite">
            Waiting for internet. It continues when you’re back online.
          </Text>
        ) : download.detail ? (
          <Text style={styles.detail}>{download.detail}</Text>
        ) : null}
        {download.label ? <Text style={styles.file}>Now: {download.label}</Text> : null}
        <Text style={styles.hint}>
          {"Keep OfflineMate open until this finishes; the screen stays on. If it's interrupted, it starts over."}
        </Text>
        <Text style={styles.hint}>{cancelNote(download.kind, hasAssistant)}</Text>
        <TouchableOpacity
          style={[styles.cancel, download.cancelling && styles.disabled]}
          onPress={download.cancel}
          disabled={download.cancelling}
          accessibilityRole="button"
          accessibilityState={{ disabled: download.cancelling }}
        >
          <Text style={styles.cancelText}>{download.cancelling ? "Cancelling…" : "Cancel download"}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/**
 * Covers the whole app while any model downloads, with its progress and Cancel. Rendered once, at
 * the root. iOS can't present a second modal over Settings' model picker or setup, so it uses a
 * window above them; on Android a new Modal opens on top, and Back doesn't close it.
 */
export function DownloadOverlay() {
  const download = useDownloadStore((s) => s.downloads[0]);
  if (Platform.OS === "ios") {
    return download ? (
      <FullWindowOverlay unstable_accessibilityContainerViewIsModal>
        <DownloadCard download={download} />
      </FullWindowOverlay>
    ) : null;
  }
  return (
    <Modal
      visible={download !== undefined}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => undefined}
    >
      {download ? <DownloadCard download={download} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(3,7,18,0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 480,
    backgroundColor: "#111827",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#1f2937",
    padding: 20,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, color: "#e5e7eb", fontSize: 18, fontWeight: "700" },
  pct: { color: "#93c5fd", fontSize: 18, fontWeight: "700" },
  detail: { color: "#cbd5e1", fontSize: 14 },
  waiting: { color: "#fcd34d", fontSize: 14, lineHeight: 20 },
  file: { color: "#9ca3af", fontSize: 13 },
  hint: { color: "#9ca3af", fontSize: 13, lineHeight: 19 },
  cancel: { alignItems: "center", paddingVertical: 12, borderRadius: 10, backgroundColor: "#1f2937" },
  cancelText: { color: "#fca5a5", fontSize: 16, fontWeight: "700" },
  disabled: { opacity: 0.6 },
});
