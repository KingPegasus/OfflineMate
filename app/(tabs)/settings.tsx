import { askForOnTimeReminders, needsExactAlarmPermission, remindersAreOnTime } from "@/utils/reminder-alarms";
import { getDownloadedModels, type DownloadedModel } from "@/ai/downloaded-models";
import { DownloadedModelsSheet } from "@/components/DownloadedModelsSheet";
import { useDeleteModel } from "@/hooks/useDeleteModel";
import { useCallback, useEffect, useState } from "react";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { VisionBadge } from "@/components/VisionBadge";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert, AppState, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from "react-native";
import Constants from "expo-constants";
import { useSettingsStore } from "@/stores/settings-store";
import {
  getModelsForTier,
  getActiveModelFileLabel,
  getTierSpec,
  MODEL_TIERS,
  modelDisplayName,
  modelSupportsVision,
  resolveModelForTier,
} from "@/ai/model-registry";
import {
  downloadTierChatAndVoice,
  getMissingDownloadBytes,
  getTierChatAndVoiceAssets,
  getTierChatAssets,
  getTierChatAssetReadiness,
  getTierVoiceDownloadMb,
} from "@/ai/model-manager";
import { aiModelsSupported } from "@/ai/ai-support";
import { UnsupportedPhoneNotice } from "@/components/UnsupportedPhoneNotice";
import { useModelDownload } from "@/hooks/useModelDownload";
import { formatBytes } from "@/utils/download-format";
import { useChatStore } from "@/stores/chat-store";
import { clearImportantMemories, countImportantMemories } from "@/context/long-term-memory";
import { getStoreListingUrl, openStoreListingForRating } from "@/stores/review-store";
import { llmEngine } from "@/ai/llm-engine";
import type { ModelTier } from "@/types/assistant";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { RestoreBackupDialog, SaveBackupDialog } from "@/components/BackupDialogs";
import { backUpNow, pickBackup, stopWeekly } from "@/backup/backup-service";
import type { BackupEnvelope } from "@/backup/backup-format";
import { backupsSupported } from "@/native/backup-files";
import { useBackupStore } from "@/stores/backup-store";
import { DIALOG_MAX_WIDTH, READABLE_MAX_WIDTH } from "@/utils/layout";
import { getDeviceRamGb } from "@/utils/device-profiler";
import { checkModelDownload, tierInUseWarning, tierNeedsLabel, tierTooBig } from "@/utils/ram-rules";
import { describePhoneRam } from "@/utils/tier-recommendation";

function safeMemoryCount(): number {
  try {
    return countImportantMemories();
  } catch {
    return 0;
  }
}

/** What each Settings option does, shown from its info button. Keep in step with docs/legal/privacy-policy.md. */
const SETTING_INFO = {
  onboarding: {
    title: "Set up again",
    body: "Runs the first-time setup again: see the size recommended for your phone, or choose another, and download it. Your chats, notes and settings stay.",
  },
  tts: {
    title: "Read replies aloud",
    body: "Reads each reply aloud with your phone's built-in voice. Off by default. Depending on your phone and voice settings, the voice provider may process the text online.",
  },
  webSearch: {
    title: "Web search and weather",
    body: "When on, questions that need current information are looked up online. Web searches go to DuckDuckGo, and the query can be your whole message. Pages you tap open outside the app. Weather questions send only the place name to Open-Meteo. On by default. Turn it off to keep every request on this device.",
  },
  history: {
    title: "Keep chat history",
    body: "When on, your chats are saved on this device and are still there after you close the app. When off (the default), chats are cleared when the app closes, and turning it off deletes saved chats. Nothing is uploaded either way.",
  },
  clear: {
    title: "Clear chats and memories",
    body: "Deletes all chats and every saved memory on this device. Memories are messages that start with \"remember\" (for example \"remember my locker code is 42\"); OfflineMate keeps them for later answers even when chat history is off. Notes aren't affected. To delete one chat, use Open chats in the Chat tab.",
  },
  onTimeReminders: {
    title: "On-time reminders",
    body: "Android can show reminders late, sometimes by an hour or more, unless you allow OfflineMate to set alarms and reminders. This opens the switch for that in your phone's settings. OfflineMate uses it only for reminders you set, and nothing is sent anywhere. If you turn it off, Android closes OfflineMate and cancels your reminders. Open OfflineMate again and it sets them again, but they may be late.",
  },
  rate: {
    title: "Rate OfflineMate",
    body: "Opens OfflineMate's Google Play page so you can rate or review it.",
  },
  privacy: {
    title: "Privacy and internet use",
    body: "Chat, notes, reminders and the other phone actions work on this phone once the download is done. The internet is used for downloads, web search (your question goes to DuckDuckGo, and pages you tap open outside the app) and weather (only the place name goes to Open-Meteo). Turn off \u201cWeb search and weather\u201d to keep everything on this phone. Backups go only where you save them. Reading replies aloud uses your phone's built-in voice, which may use an online service.",
  },
  backup: {
    title: "Save a backup",
    body: "Saves your notes, memories and, if you choose, your chats and their photos as one file, wherever you pick: Google Drive, Downloads or another app. OfflineMate doesn't upload it; if you pick Google Drive, the Drive app does. Add a password and only you can open it. You can also have OfflineMate save a new copy to that file every week. Models aren't included.",
  },
  restore: {
    title: "Restore from a backup",
    body: "Opens a backup you saved, from Google Drive, Downloads or another app. You can add what's in it to what's on this phone, or replace everything here with it.",
  },
  technical: {
    title: "Show technical details",
    body: "Shows the reply speed under each answer (in tokens per second), the exact model name and id in Chat and Settings, and tool ids in the Tools tab. Off by default.",
  },
} as const;

type SettingInfo = { title: string; body: string };

function InfoButton({ info }: { info: SettingInfo }) {
  return (
    <Pressable
      onPress={() => Alert.alert(info.title, info.body)}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={`About ${info.title}`}
      style={styles.infoButton}
    >
      <Ionicons name="information-circle-outline" size={20} color="#9ca3af" />
    </Pressable>
  );
}

/** A tappable action with an info button that explains it. */
function SettingRow({ label, info, onPress, last }: { label: string; info: SettingInfo; onPress: () => void; last?: boolean }) {
  return (
    <View style={[styles.settingRow, last && styles.settingRowLast]}>
      <Text style={[styles.link, styles.settingLabel]} onPress={onPress} accessibilityRole="button">
        {label}
      </Text>
      <InfoButton info={info} />
    </View>
  );
}

/** An on/off option: the label and the switch both toggle it. */
function ToggleRow({
  label,
  value,
  info,
  onValueChange,
  last,
}: {
  label: string;
  value: boolean;
  info: SettingInfo;
  onValueChange: (value: boolean) => void;
  last?: boolean;
}) {
  return (
    <View style={[styles.settingRow, last && styles.settingRowLast]}>
      <Text style={[styles.toggleLabel, styles.settingLabel]} onPress={() => onValueChange(!value)}>
        {label}
      </Text>
      <InfoButton info={info} />
      <Switch
        style={styles.switch}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: "#374151", true: "#2563eb" }}
        thumbColor="#f9fafb"
        accessibilityLabel={label}
      />
    </View>
  );
}

/** One line of the "Your setup" summary. */
function SummaryLine({
  icon,
  text,
  tone,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  text: string;
  tone?: "good" | "warn";
}) {
  const color = tone === "good" ? "#86efac" : tone === "warn" ? "#fcd34d" : "#9ca3af";
  return (
    <View style={styles.summaryLine}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.summaryText, tone && { color }]}>{text}</Text>
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { isWide } = useBreakpoint();
  /** Phones up to about 4.7" (under 380 dp wide) get a shorter summary card. */
  const compactSummary = useWindowDimensions().width < 380;
  const selectedTier = useSettingsStore((s) => s.selectedTier);
  const tierModelIds = useSettingsStore((s) => s.tierModelIds);
  const setTier = useSettingsStore((s) => s.setSelectedTier);
  const setTierModelId = useSettingsStore((s) => s.setTierModelId);
  const voiceEnabled = useSettingsStore((s) => s.voiceEnabled);
  const setVoiceEnabled = useSettingsStore((s) => s.setVoiceEnabled);
  const webSearchEnabled = useSettingsStore((s) => s.webSearchEnabled);
  const setWebSearchEnabled = useSettingsStore((s) => s.setWebSearchEnabled);
  const persistChatHistory = useSettingsStore((s) => s.persistChatHistory);
  const setPersistChatHistory = useSettingsStore((s) => s.setPersistChatHistory);
  const showTechnicalDetails = useSettingsStore((s) => s.showTechnicalDetails);
  const setShowTechnicalDetails = useSettingsStore((s) => s.setShowTechnicalDetails);
  const clearAllConversations = useChatStore((s) => s.clearAllConversations);
  const canBackUp = backupsSupported();
  const weeklyBackup = useBackupStore((s) => s.weekly);
  const [saveDialog, setSaveDialog] = useState<null | "save" | "weekly">(null);
  const [restoring, setRestoring] = useState<{ envelope: BackupEnvelope; name: string | null } | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [memoryCount, setMemoryCount] = useState(0);
  const [phoneRamGb, setPhoneRamGb] = useState<number | null>(null);
  useEffect(() => {
    void getDeviceRamGb()
      .then(setPhoneRamGb)
      .catch(() => setPhoneRamGb(null));
  }, []);
  // Re-count when the tab is shown: "remember ..." messages add memories from the Chat tab.
  useFocusEffect(
    useCallback(() => {
      setMemoryCount(safeMemoryCount());
    }, []),
  );
  const tierSpec = getTierSpec(selectedTier);
  const activeModelId = tierModelIds[selectedTier] ?? null;
  const activeModel = resolveModelForTier(selectedTier, activeModelId);
  const [modelReadinessByTier, setModelReadinessByTier] = useState<
    Record<ModelTier, Record<string, boolean>>
  >({
    lite: {},
    standard: {},
    full: {},
  });
  const [isCheckingReadinessTier, setIsCheckingReadinessTier] = useState<ModelTier | null>(null);
  const [modelPickerTier, setModelPickerTier] = useState<ModelTier | null>(null);
  const modelDownload = useModelDownload();
  const [showDownloadedModels, setShowDownloadedModels] = useState(false);
  const [downloadedModels, setDownloadedModels] = useState<DownloadedModel[]>([]);
  const isDownloadingSelected = modelDownload.active;
  /** On phones that can't run any model, an explanation replaces choosing and downloading one. */
  const canRunModels = aiModelsSupported();
  const [lastReadinessCheckByTier, setLastReadinessCheckByTier] = useState<Record<ModelTier, Date | null>>({
    lite: null,
    standard: null,
    full: null,
  });
  const appVersion = Constants.expoConfig?.version ?? "unknown";
  const canRateApp = getStoreListingUrl() !== null;
  const modalTier = modelPickerTier ?? selectedTier;
  const modalTierSpec = getTierSpec(modalTier);
  const modalModels = getModelsForTier(modalTier);
  const modalReadiness = modelReadinessByTier[modalTier];
  /**
   * The model picked in the sheet. Nothing changes until it's confirmed: "Use …" when it's on the
   * phone, or after "Download now" finishes. Cancel keeps the assistant as it was.
   */
  const [pickedModelId, setPickedModelId] = useState<string | null>(null);
  const modalActiveModel = resolveModelForTier(modalTier, pickedModelId ?? tierModelIds[modalTier]);
  /** Stored form of the pick: the tier default is saved as null. */
  const modalActiveModelId = modalActiveModel.id === modalTierSpec.primary.id ? null : modalActiveModel.id;
  const modalSelectedReady = modalReadiness[modalActiveModel.id] ?? false;
  /** True when the pick is what's already in use, so there's nothing to confirm. */
  const pickIsInUse = modalTier === selectedTier && modalActiveModel.id === activeModel.id;
  const isCheckingReadiness = isCheckingReadinessTier === modalTier;
  /** What "Download now" will fetch: only the files that are missing, the same figure the progress card uses. */
  const [modalBytesLeft, setModalBytesLeft] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getMissingDownloadBytes(getTierChatAndVoiceAssets(modalTier, modalActiveModelId)).then((bytes) => {
      if (!cancelled) setModalBytesLeft(bytes);
    });
    return () => {
      cancelled = true;
    };
  }, [modalTier, modalActiveModelId, modalSelectedReady, isDownloadingSelected]);

  const refreshReadinessForTier = useCallback(async (tier: ModelTier) => {
    setIsCheckingReadinessTier(tier);
    try {
      const spec = getTierSpec(tier);
      const models = getModelsForTier(tier);
      const checks = await Promise.all(
        models.map(async (model) => {
          const readiness = await getTierChatAssetReadiness(
            tier,
            model.id === spec.primary.id ? null : model.id,
          );
          return [model.id, readiness.ready] as const;
        }),
      );
      setModelReadinessByTier((prev) => ({ ...prev, [tier]: Object.fromEntries(checks) }));
      setLastReadinessCheckByTier((prev) => ({ ...prev, [tier]: new Date() }));
    } finally {
      setIsCheckingReadinessTier((curr) => (curr === tier ? null : curr));
    }
  }, []);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      void refreshReadinessForTier(selectedTier);
    }, 0);
    return () => clearTimeout(timeoutId);
  }, [refreshReadinessForTier, selectedTier]);

  const refreshDownloadedModels = useCallback(async () => {
    try {
      setDownloadedModels(await getDownloadedModels({ selectedTier, tierModelIds }));
    } catch (err) {
      console.warn("[OfflineMate] Settings: listing downloaded models failed", err);
    }
  }, [selectedTier, tierModelIds]);

  /** Null until checked, and where the permission doesn't exist (iOS, Android 11 and older). */
  const [onTimeReminders, setOnTimeReminders] = useState<boolean | null>(null);
  const refreshOnTimeReminders = useCallback(async () => {
    if (needsExactAlarmPermission()) setOnTimeReminders(await remindersAreOnTime());
  }, []);

  // It's changed in the phone's settings, so check again whenever the app comes back.
  useFocusEffect(
    useCallback(() => {
      const timeoutId = setTimeout(() => void refreshOnTimeReminders(), 0);
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") void refreshOnTimeReminders();
      });
      return () => {
        clearTimeout(timeoutId);
        sub.remove();
      };
    }, [refreshOnTimeReminders]),
  );

  const handleOnTimeReminders = async () => {
    if (onTimeReminders) {
      // Android's request returns at once when it's already on, so explain where to change it.
      Alert.alert(
        "On-time reminders are on",
        "To turn them off, open your phone's Settings app, search for “alarms and reminders” and turn off the switch for OfflineMate. Android then closes OfflineMate and cancels your reminders until you open it again.",
      );
      return;
    }
    await askForOnTimeReminders();
    await refreshOnTimeReminders();
  };

  // Setup and Chat can download models too, so check each time Settings opens.
  useFocusEffect(
    useCallback(() => {
      const timeoutId = setTimeout(() => void refreshDownloadedModels(), 0);
      return () => clearTimeout(timeoutId);
    }, [refreshDownloadedModels]),
  );

  const { deletingId, confirmDelete } = useDeleteModel(
    useCallback(async () => {
      await Promise.all([refreshDownloadedModels(), refreshReadinessForTier(modalTier)]);
    }, [refreshDownloadedModels, refreshReadinessForTier, modalTier]),
  );

  /** For the "Not enough space" warning: the models to delete may belong to another size. */
  const openDownloadedModels = () => {
    if (modelPickerTier === null) {
      setShowDownloadedModels(true);
      return;
    }
    // iOS can't open a second sheet until the model picker has finished closing.
    closePicker();
    setTimeout(() => setShowDownloadedModels(true), SHEET_CLOSE_MS);
  };

  const handleOpenTierPicker = (tier: ModelTier) => {
    if (isDownloadingSelected || !canRunModels) return;
    // Only opens the sheet: switching waits for "Use …" or a finished download.
    setPickedModelId(resolveModelForTier(tier, tierModelIds[tier]).id);
    setModelPickerTier(tier);
    void refreshReadinessForTier(tier);
    void refreshDownloadedModels();
  };

  const closePicker = () => {
    setModelPickerTier(null);
    setPickedModelId(null);
  };

  /** Makes this tier and model the one chat uses. */
  const commitModelChoice = (tier: ModelTier, modelId: string | null) => {
    const changed = tier !== selectedTier || (tierModelIds[tier] ?? null) !== modelId;
    if (!changed) return;
    llmEngine.cancelPendingLoad();
    setTierModelId(tier, modelId);
    setTier(tier);
  };

  // Chat's model error links here with ?tier=<key>: open that tier's picker so the user can download.
  const { tier: tierParam, at: tierParamAt } = useLocalSearchParams<{ tier?: string; at?: string }>();
  useEffect(() => {
    if (!tierParam) return;
    const target = MODEL_TIERS.find((t) => t.key === tierParam)?.key;
    const timeoutId = setTimeout(() => {
      if (target) handleOpenTierPicker(target);
      // Clear the params; `at` (a timestamp per tap) also re-triggers this effect if clearing is ignored.
      router.setParams({ tier: undefined, at: undefined } as never);
    }, 0);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per incoming link
  }, [tierParam, tierParamAt]);

  const handleSelectModelInModal = (modelId: string) => {
    if (isDownloadingSelected) return;
    setPickedModelId(modelId);
  };

  const handleDownloadModalModel = async (redownload = false, ramChecked = false) => {
    if ((modalSelectedReady && !redownload) || isDownloadingSelected) return;
    const tier = modalTier;
    const model = modalActiveModel;
    const modelId = modalActiveModelId ?? null;
    let voiceFailed = false;
    const outcome = await modelDownload.start(
      getTierChatAndVoiceAssets(tier, modelId),
      async () => {
        if (redownload) {
          // Free the loaded copy, so the next message loads the new files. The old files stay on the
          // phone until the new ones are complete, so cancelling keeps them.
          llmEngine.cancelPendingLoad();
          llmEngine.unload();
        }
        // Tiers use different Whisper sizes; fetch this tier's too so the mic works offline later.
        ({ voiceFailed } = await downloadTierChatAndVoice(tier, modelId, undefined, { redownload }));
      },
      // A re-download fetches the chat files again beside the old ones, so the storage and mobile-data
      // checks count them.
      {
        replacing: redownload ? getTierChatAssets(tier, modelId) : [],
        onFreeUpSpace: openDownloadedModels,
        ram: ramChecked ? undefined : { tier, model },
      },
    );
    await refreshReadinessForTier(tier);
    await refreshDownloadedModels();
    if (outcome === "done") {
      // Switch only now that it's on the phone; a cancelled or failed download changes nothing.
      commitModelChoice(tier, modelId);
      closePicker();
      const voiceNote = voiceFailed ? " Voice typing didn't download; tap the mic to try again." : "";
      Alert.alert(
        "Ready to chat",
        `${getTierSpec(tier).label} (${model.family} ${model.size}) is downloaded and now in use. It works without internet.${voiceNote}`,
      );
    }
  };

  /**
   * Asks before a download starts: what it is, how big, and that nothing changes until it's done. The RAM
   * check comes first, so nobody agrees to a big download and is then told it won't run.
   */
  const confirmDownload = () => {
    const ram = checkModelDownload(modalTier, modalActiveModel, phoneRamGb);
    if (ram.kind === "blocked") {
      Alert.alert(ram.title, ram.message);
      return;
    }
    const size = formatBytes(
      modalBytesLeft ?? (modalActiveModel.estimatedSizeMb + getTierVoiceDownloadMb(modalTier)) * 1024 * 1024,
    );
    const about = `${modelDisplayName(modalActiveModel)} is about ${size}, including voice typing. Your current assistant stays in use until the download finishes. Wi-Fi works best.`;
    Alert.alert(
      ram.kind === "warn" ? ram.title : `Download ${modalTierSpec.label}?`,
      ram.kind === "warn" ? `${ram.message}\n\n${about}` : about,
      [
        { text: "Not now", style: "cancel" },
        // Already checked here, so the download doesn't ask again.
        { text: ram.kind === "warn" ? "Download anyway" : "Download", onPress: () => void handleDownloadModalModel(false, true) },
      ],
    );
  };

  const handleClearChatsAndMemories = () => {
    const memories = safeMemoryCount();
    const what = memories > 0 ? `all chats and ${memories} saved ${memories === 1 ? "memory" : "memories"}` : "all chats";
    Alert.alert("Clear chats and memories", `Delete ${what} on this device? Notes aren't affected. This can't be undone.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          clearAllConversations();
          try {
            clearImportantMemories();
            setMemoryCount(0);
          } catch (e) {
            console.warn("[OfflineMate] Settings: clearing memories failed", e);
            setMemoryCount(safeMemoryCount());
          }
        },
      },
    ]);
  };
  const handleRestore = async () => {
    const picked = await pickBackup();
    if (picked.status === "failed") Alert.alert("Can't restore this file", picked.message);
    if (picked.status === "picked") setRestoring({ envelope: picked.envelope, name: picked.name });
  };

  const handleBackUpNow = async () => {
    setBackingUp(true);
    try {
      const ok = await backUpNow();
      if (ok) Alert.alert("Backup saved", `A new copy was saved to ${weeklyBackup?.name ?? "your backup file"}.`);
    } finally {
      setBackingUp(false);
    }
  };

  const handleStopWeekly = () => {
    Alert.alert("Stop weekly backups?", "Your backup file stays where it is. OfflineMate just stops updating it.", [
      { text: "Cancel", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => void stopWeekly() },
    ]);
  };

  const handleTogglePersistHistory = () => {
    if (persistChatHistory) {
      Alert.alert(
        "Turn off chat history",
        "Turning this off will clear saved chats on this device. Continue?",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Turn off & clear",
            style: "destructive",
            onPress: () => {
              setPersistChatHistory(false);
              // All saved chats, not just the open one (the dialog promises "saved chats").
              clearAllConversations();
            },
          },
        ],
      );
      return;
    }
    setPersistChatHistory(true);
  };

  const currentReady: boolean | undefined = modelReadinessByTier[selectedTier][activeModel.id];
  const assistantStatus =
    currentReady === undefined ? "Checking…" : currentReady ? "Downloaded · works without internet" : "Not downloaded yet";

  return (
    // The header already covers the status bar; padding the top again left an empty band.
    <SafeAreaView style={styles.root} edges={isWide ? ["bottom"] : []}>
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, isWide && styles.contentWide]} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Your setup</Text>
        {canRunModels ? (
        <View style={styles.summaryCard}>
          <View style={styles.summaryHead}>
            <Ionicons name="sparkles-outline" size={24} color="#93c5fd" />
            <View style={styles.summaryHeadText}>
              <Text style={styles.summaryName}>{tierSpec.label} assistant</Text>
              <Text style={styles.summaryModel}>
                {modelDisplayName(activeModel)}
                {showTechnicalDetails ? ` (${activeModel.id})` : ""}
              </Text>
            </View>
          </View>
          <SummaryLine
            icon={currentReady ? "checkmark-circle-outline" : "cloud-download-outline"}
            text={assistantStatus}
            tone={currentReady ? "good" : currentReady === false ? "warn" : undefined}
          />
          {modelSupportsVision(activeModel) ? <SummaryLine icon="image-outline" text="Can look at photos" /> : null}
          {currentReady === false && !isDownloadingSelected ? (
            <Pressable style={styles.summaryButton} onPress={() => handleOpenTierPicker(selectedTier)} accessibilityRole="button">
              <Text style={styles.summaryButtonText}>Download now</Text>
            </Pressable>
          ) : null}
          {/* The options are right below under Change settings; on a narrow phone this line only adds scrolling. */}
          {compactSummary ? null : <View style={styles.divider} />}
          {compactSummary ? null : (
          <SummaryLine
            icon="options-outline"
            text={[
              `Read aloud ${voiceEnabled ? "on" : "off"}`,
              `web search ${webSearchEnabled ? "on" : "off"}`,
              persistChatHistory ? "chats kept" : "chats cleared on close",
              ...(memoryCount > 0 ? [`${memoryCount} ${memoryCount === 1 ? "memory" : "memories"}`] : []),
            ].join(" · ")}
          />
          )}
        </View>
        ) : (
          <UnsupportedPhoneNotice
            action={
              downloadedModels.length > 0
                ? {
                    label: `Delete models (${formatBytes(downloadedModels.reduce((total, m) => total + m.bytes, 0))})`,
                    onPress: () => setShowDownloadedModels(true),
                  }
                : undefined
            }
          />
        )}

        <Text style={[styles.title, styles.titleGap]}>Change settings</Text>
        {canRunModels ? (
        <>
        <Text style={styles.groupTitle}>Assistant size</Text>
        <Text style={styles.hint}>
          Smaller is faster; bigger is smarter but needs more memory (RAM).
          {describePhoneRam(phoneRamGb) ? ` ${describePhoneRam(phoneRamGb)}` : ""} Tap one to change it.
        </Text>
        <View style={styles.sizeRow}>
          {MODEL_TIERS.map((tier) => {
            const inUse = tier.key === selectedTier;
            return (
              <Pressable
                key={tier.key}
                style={[styles.sizeCell, inUse && styles.selected]}
                onPress={() => handleOpenTierPicker(tier.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: inUse }}
                accessibilityHint="Choose or download a model for this size"
              >
                <Text style={styles.itemTitle}>{tier.label}</Text>
                <Text style={styles.itemSubtitle}>{tier.ramLabel}</Text>
                {inUse ? (
                  <Text style={styles.inUseTag}>In use</Text>
                ) : tierTooBig(tier.key, phoneRamGb) ? (
                  <Text style={styles.tooBigTag}>{tierNeedsLabel(tier.key)}</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.itemSubtitle}>
          {tierSpec.summary} Uses {modelDisplayName(activeModel)}
          {activeModel.id === tierSpec.primary.id ? " (recommended)." : " (your choice)."}
        </Text>
        {tierInUseWarning(selectedTier, phoneRamGb) ? (
          <Text style={styles.ramWarning}>{tierInUseWarning(selectedTier, phoneRamGb)}</Text>
        ) : null}
        </>
        ) : null}

        <Text style={styles.groupTitle}>Options</Text>
        <View style={styles.group}>
          <ToggleRow label="Read replies aloud" value={voiceEnabled} info={SETTING_INFO.tts} onValueChange={setVoiceEnabled} />
          <ToggleRow
            label="Web search and weather"
            value={webSearchEnabled}
            info={SETTING_INFO.webSearch}
            onValueChange={setWebSearchEnabled}
          />
          <ToggleRow
            label="Keep chats after closing the app"
            value={persistChatHistory}
            info={SETTING_INFO.history}
            onValueChange={() => handleTogglePersistHistory()}
          />
          {onTimeReminders === null ? null : (
            <SettingRow
              label={`On-time reminders: ${onTimeReminders ? "on" : "off"}`}
              info={SETTING_INFO.onTimeReminders}
              onPress={() => void handleOnTimeReminders()}
            />
          )}
          <SettingRow
            label={memoryCount > 0 ? `Clear chats and memories (${memoryCount} saved)` : "Clear chats and memories"}
            info={SETTING_INFO.clear}
            onPress={handleClearChatsAndMemories}
          />
          <SettingRow
            label="Privacy and internet use"
            info={SETTING_INFO.privacy}
            onPress={() => Alert.alert(SETTING_INFO.privacy.title, SETTING_INFO.privacy.body)}
          />
          <SettingRow label="Set up again" info={SETTING_INFO.onboarding} onPress={() => router.push("/onboarding")} last={!canRateApp} />
          {canRateApp ? (
            <SettingRow
              label="Rate OfflineMate"
              info={SETTING_INFO.rate}
              onPress={() => {
                void openStoreListingForRating().then((opened) => {
                  if (!opened) Alert.alert("Couldn't open the store", "Search for OfflineMate in Google Play to rate it.");
                });
              }}
              last
            />
          ) : null}
        </View>

        {canBackUp ? (
          <>
            <Text style={styles.groupTitle}>Backup</Text>
            <View style={styles.group}>
              <SettingRow label="Save a backup" info={SETTING_INFO.backup} onPress={() => setSaveDialog("save")} />
              <SettingRow
                label="Restore from a backup"
                info={SETTING_INFO.restore}
                onPress={() => void handleRestore()}
                last={!weeklyBackup}
              />
              {weeklyBackup ? (
                <>
                  <View style={styles.backupStatus}>
                    <Text style={styles.itemSubtitle}>
                      Weekly backup to {weeklyBackup.name ?? "your file"}
                      {weeklyBackup.encrypted ? ", with a password" : ""}.
                      {weeklyBackup.lastSuccessAt
                        ? ` Last saved ${new Date(weeklyBackup.lastSuccessAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.`
                        : ""}
                    </Text>
                    {weeklyBackup.lastError ? <Text style={styles.ramWarning}>{weeklyBackup.lastError}</Text> : null}
                  </View>
                  {weeklyBackup.lastError ? (
                    <View style={styles.settingRow}>
                      <Text style={[styles.link, styles.settingLabel]} onPress={() => setSaveDialog("weekly")} accessibilityRole="button">
                        Choose a backup file again
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.settingRow}>
                    <Text
                      style={[styles.link, styles.settingLabel, backingUp && styles.disabledLink]}
                      onPress={backingUp ? undefined : () => void handleBackUpNow()}
                      accessibilityRole="button"
                    >
                      {backingUp ? "Saving a new copy…" : "Back up now"}
                    </Text>
                  </View>
                  <View style={[styles.settingRow, styles.settingRowLast]}>
                    <Text style={[styles.link, styles.settingLabel]} onPress={handleStopWeekly} accessibilityRole="button">
                      Stop weekly backups
                    </Text>
                  </View>
                </>
              ) : null}
            </View>
            {saveDialog ? <SaveBackupDialog weeklyFirst={saveDialog === "weekly"} onClose={() => setSaveDialog(null)} /> : null}
            {restoring ? (
              <RestoreBackupDialog
                envelope={restoring.envelope}
                name={restoring.name}
                onClose={(restored) => {
                  setRestoring(null);
                  if (restored) setMemoryCount(safeMemoryCount());
                }}
              />
            ) : null}
          </>
        ) : null}

        <Text style={styles.groupTitle}>Advanced</Text>
        <View style={styles.group}>
          <ToggleRow
            label="Show technical details"
            value={showTechnicalDetails}
            info={SETTING_INFO.technical}
            onValueChange={setShowTechnicalDetails}
            last
          />
        </View>
        {showTechnicalDetails ? (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionBody}>
              Tier: {tierSpec.name} ({tierSpec.targetRam}){"\n"}
              Model: {modelDisplayName(activeModel)} · {activeModel.id} · {activeModel.quantization}{"\n"}
              File: {getActiveModelFileLabel(selectedTier, activeModelId)}{"\n"}
              Chat runs on an on-device LLM; notes are found with local retrieval (RAG).
            </Text>
          </View>
        ) : null}
        <Text style={styles.versionLabel}>App version: {appVersion}</Text>
      </ScrollView>

      <DownloadedModelsSheet
        visible={showDownloadedModels}
        onClose={() => setShowDownloadedModels(false)}
        onDeleted={() => {
          void refreshDownloadedModels();
          void refreshReadinessForTier(selectedTier);
        }}
      />

      <Modal
        transparent
        visible={modelPickerTier !== null}
        animationType="slide"
        onRequestClose={closePicker}
      >
        <View style={[styles.modalBackdrop, isWide && styles.modalBackdropWide]}>
          <View style={[styles.modalCard, isWide && styles.modalCardWide]}>
            <Text style={styles.modalTitle}>{modalTierSpec.label}: choose a model</Text>
            <Text style={styles.modalHint}>
              The recommended one suits most people. Models with the image icon can look at photos.
            </Text>
            {showTechnicalDetails ? (
              <Text style={styles.modalHint}>
                Last checked: {lastReadinessCheckByTier[modalTier]?.toLocaleTimeString() ?? "Not checked yet"}
              </Text>
            ) : null}
            <Text
              style={[styles.modalAction, (isCheckingReadiness || isDownloadingSelected) && styles.disabledLink]}
              onPress={() => {
                if (isCheckingReadiness || isDownloadingSelected) return;
                void refreshReadinessForTier(modalTier);
              }}
            >
              {isCheckingReadiness ? "Checking downloads…" : "Check downloads again"}
            </Text>
            {/* Only the list scrolls, so the buttons stay inside the sheet however many models a size has. */}
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalOptions}>
              {modalModels.map((model) => {
                const isPrimary = model.id === modalTierSpec.primary.id;
                const isSelected = model.id === modalActiveModel.id;
                const inUse = modalTier === selectedTier && model.id === activeModel.id;
                const ready = modalReadiness[model.id];
                const onPhone = downloadedModels.find((m) => m.id === model.id);
                const readinessBadge = isCheckingReadiness && ready === undefined
                  ? "Checking..."
                  : ready
                    ? "Downloaded"
                    : onPhone
                      ? "Partly downloaded"
                      : "Not downloaded";
                return (
                  <View key={model.id} style={[styles.modalOption, isSelected && styles.selected]}>
                  {/* Beside Delete, not around it: a screen reader can't reach a button inside another. */}
                  <Pressable
                    style={styles.modalOptionMain}
                    onPress={() => handleSelectModelInModal(model.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={styles.modalOptionTitleRow}>
                      <Text style={styles.modalOptionTitle}>
                        {modelDisplayName(model)}
                        {isPrimary ? " (recommended)" : ""}
                      </Text>
                      {modelSupportsVision(model) ? <VisionBadge /> : null}
                    </View>
                    <Text style={styles.modalOptionMeta}>
                      {readinessBadge}
                      {onPhone ? ` · ${formatBytes(onPhone.bytes)}` : ""}
                      {/* Also when another size uses the same model, or chat falls back to it. */}
                      {inUse || onPhone?.inUse ? " · In use" : ""}
                      {showTechnicalDetails ? ` · ${model.id}` : ""}
                    </Text>
                  </Pressable>
                  {onPhone && !onPhone.inUse ? (
                    <Pressable
                      style={[styles.modalDelete, deletingId !== null && styles.modalDeleteDisabled]}
                      onPress={() => confirmDelete(onPhone)}
                      disabled={deletingId !== null || isDownloadingSelected}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${onPhone.name}, ${formatBytes(onPhone.bytes)}`}
                    >
                      <Ionicons name="trash-outline" size={16} color="#fca5a5" />
                      <Text style={styles.modalDeleteText}>{deletingId === model.id ? "Deleting…" : "Delete"}</Text>
                    </Pressable>
                  ) : null}
                  </View>
                );
              })}
            {modalSelectedReady && !isDownloadingSelected && deletingId === null && (
              <Text
                style={styles.modalAction}
                onPress={() =>
                  Alert.alert(
                    "Re-download model",
                    `Download ${modalActiveModel.family} ${modalActiveModel.size} again (${modalActiveModel.estimatedSizeMb} MB)? Use this if chat says the model could not load. The copy on your phone stays until the new one is ready.`,
                    [
                      { text: "Cancel", style: "cancel" },
                      { text: "Re-download", onPress: () => void handleDownloadModalModel(true) },
                    ],
                  )
                }
              >
                Re-download (fixes a damaged download)
              </Text>
            )}
            </ScrollView>
            {!isDownloadingSelected && !pickIsInUse && !modalSelectedReady ? (
              <Text style={styles.modalHint}>
                Your current assistant stays in use until the download finishes. Includes voice typing.
              </Text>
            ) : null}
            <View style={styles.modalButtons}>
              <Pressable style={styles.modalSecondary} onPress={closePicker} accessibilityRole="button">
                <Text style={styles.modalSecondaryText}>
                  {pickIsInUse && modalSelectedReady ? "Close" : "Cancel"}
                </Text>
              </Pressable>
              {/* Hidden while a model is being deleted, so it can't be chosen. */}
              {isDownloadingSelected || deletingId !== null || (pickIsInUse && modalSelectedReady) ? null : modalSelectedReady ? (
                <Pressable
                  style={styles.modalPrimary}
                  onPress={() => {
                    commitModelChoice(modalTier, modalActiveModelId);
                    closePicker();
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.modalPrimaryText}>Use {modalTierSpec.label}</Text>
                </Pressable>
              ) : (
                <Pressable style={styles.modalPrimary} onPress={confirmDownload} accessibilityRole="button">
                  <Text style={styles.modalPrimaryText}>
                    {`Download now · ${formatBytes(
                      modalBytesLeft ?? (modalActiveModel.estimatedSizeMb + getTierVoiceDownloadMb(modalTier)) * 1024 * 1024,
                    )}`}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/** Time for the model picker to slide away before another sheet opens. */
const SHEET_CLOSE_MS = 600;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b1020" },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 36 },
  contentWide: { width: "100%", maxWidth: READABLE_MAX_WIDTH, alignSelf: "center", paddingTop: 24 },
  title: { color: "#e5e7eb", fontSize: 20, fontWeight: "700", marginBottom: 12 },
  titleGap: { marginTop: 24, marginBottom: 4 },
  groupTitle: { color: "#93c5fd", fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 18, marginBottom: 8 },
  group: { backgroundColor: "#111827", borderRadius: 10, borderWidth: 1, borderColor: "#1f2937", paddingHorizontal: 12 },
  summaryCard: { backgroundColor: "#111827", borderWidth: 1, borderColor: "#1f2937", borderRadius: 12, padding: 14, gap: 8 },
  summaryHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 2 },
  summaryHeadText: { flex: 1 },
  summaryName: { color: "#f9fafb", fontSize: 18, fontWeight: "800" },
  summaryModel: { color: "#9ca3af", fontSize: 12, marginTop: 2 },
  summaryLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  summaryText: { color: "#cbd5e1", flex: 1 },
  summaryButton: { backgroundColor: "#2563eb", borderRadius: 8, paddingVertical: 10, alignItems: "center", marginTop: 2 },
  summaryButtonText: { color: "#f9fafb", fontWeight: "700" },
  divider: { height: 1, backgroundColor: "#1f2937", marginVertical: 2 },
  itemTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sizeRow: { flexDirection: "row", gap: 8, marginBottom: 8 },
  sizeCell: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    backgroundColor: "#111827",
    borderRadius: 10,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#1f2937",
  },
  inUseTag: {
    color: "#0b1020",
    backgroundColor: "#93c5fd",
    fontSize: 11,
    fontWeight: "700",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 1,
    overflow: "hidden",
  },
  toggleLabel: { color: "#e5e7eb", fontWeight: "600" },
  subtitle: { color: "#e5e7eb", fontSize: 16, fontWeight: "600", marginTop: 4, marginBottom: 8 },
  hint: { color: "#9ca3af", fontSize: 12, lineHeight: 18, marginBottom: 8 },
  activeModelCard: {
    backgroundColor: "#111827",
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  activeLabel: { color: "#93c5fd", fontSize: 12, fontWeight: "600", marginBottom: 4 },
  activeValue: { color: "#e5e7eb", fontSize: 14, fontWeight: "600" },
  section: { gap: 8 },
  item: { backgroundColor: "#111827", borderRadius: 10, padding: 10, borderWidth: 1, borderColor: "#1f2937" },
  itemTitle: { color: "#e5e7eb", fontWeight: "700" },
  itemSubtitle: { color: "#9ca3af", marginTop: 4, fontSize: 12 },
  selected: { borderWidth: 1, borderColor: "#60a5fa" },
  link: { color: "#93c5fd", fontWeight: "600" },
  settingRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderBottomWidth: 1, borderBottomColor: "#1f2937" },
  settingRowLast: { borderBottomWidth: 0 },
  settingLabel: { flex: 1 },
  infoButton: { padding: 2 },
  backupStatus: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#1f2937" },
  tooBigTag: { color: "#fcd34d", fontSize: 11, fontWeight: "700", marginTop: 4, textAlign: "center" },
  ramWarning: { color: "#fcd34d", fontSize: 13, lineHeight: 18, marginTop: 6 },
  // React Native puts switches at the top of the row by default.
  switch: { alignSelf: "center" },
  disabledLink: { color: "#64748b" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 16,
  },
  modalBackdropWide: { alignItems: "center" },
  modalCardWide: { width: "100%", maxWidth: DIALOG_MAX_WIDTH, padding: 20 },
  modalCard: {
    backgroundColor: "#0f172a",
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 12,
    padding: 12,
    gap: 8,
    maxHeight: "85%",
  },
  modalTitle: { color: "#e5e7eb", fontSize: 18, fontWeight: "700" },
  modalHint: { color: "#9ca3af", fontSize: 12, lineHeight: 18 },
  modalScroll: { flexShrink: 1 },
  modalOptions: { gap: 8, marginTop: 4, paddingBottom: 4 },
  modalOption: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#111827",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1f2937",
  },
  // The whole row except Delete picks the model.
  modalOptionMain: { flex: 1, padding: 10 },
  modalDelete: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    marginRight: 8,
    borderRadius: 8,
    backgroundColor: "#1f2937",
  },
  modalDeleteText: { color: "#fca5a5", fontWeight: "700" },
  modalDeleteDisabled: { opacity: 0.6 },
  modalOptionTitle: { color: "#e5e7eb", fontWeight: "700", flexShrink: 1 },
  modalOptionTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  modalOptionMeta: { color: "#9ca3af", marginTop: 4, fontSize: 12 },
  modalAction: { color: "#93c5fd", fontWeight: "600", marginTop: 6 },
  modalButtons: { flexDirection: "row", gap: 10, marginTop: 10 },
  modalSecondary: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#374151",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  modalSecondaryText: { color: "#cbd5e1", fontWeight: "700" },
  modalPrimary: { flex: 1.4, backgroundColor: "#2563eb", borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  modalPrimaryText: { color: "#f9fafb", fontWeight: "700" },
  sectionCard: {
    marginTop: 16,
    backgroundColor: "#111827",
    borderColor: "#1f2937",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  sectionTitle: { color: "#e5e7eb", fontWeight: "700" },
  sectionBody: { color: "#9ca3af", fontSize: 12, lineHeight: 18 },
  advancedTitle: { marginTop: 24, color: "#e5e7eb", fontSize: 16, fontWeight: "700" },
  versionLabel: { marginTop: 20, color: "#9ca3af", fontSize: 12 },
});

