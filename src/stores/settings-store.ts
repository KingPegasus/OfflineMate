import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import * as SecureStore from "expo-secure-store";
import { getModelsForTier, OLD_TIER_DEFAULT_IDS, PREVIOUS_FULL_DEFAULT_ID } from "@/ai/model-registry";
import type { ModelTier } from "@/types/assistant";

type TierModelIds = Record<ModelTier, string | null>;

const MIGRATE_DEFAULTS = {
  selectedTier: "standard" as ModelTier,
  tierModelIds: {
    lite: null,
    standard: null,
    full: null,
  } as TierModelIds,
  voiceEnabled: false,
  webSearchEnabled: true,
  hasCompletedOnboarding: false,
  persistChatHistory: false,
  showTechnicalDetails: false,
  askedForOnTimeReminders: false,
};

const SETTINGS_KEYS = [
  "selectedTier",
  "tierModelIds",
  "voiceEnabled",
  "webSearchEnabled",
  "hasCompletedOnboarding",
  "persistChatHistory",
  "showTechnicalDetails",
  "askedForOnTimeReminders",
] as const;

function normalizeModelIdForTier(tier: ModelTier, value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return null;
  const allowed = new Set(getModelsForTier(tier).map((m) => m.id));
  return allowed.has(value) ? value : null;
}

function normalizeTierModelIds(value: unknown): TierModelIds {
  const input = (value && typeof value === "object")
    ? (value as Partial<Record<ModelTier, unknown>>)
    : {};
  return {
    lite: normalizeModelIdForTier("lite", input.lite),
    standard: normalizeModelIdForTier("standard", input.standard),
    full: normalizeModelIdForTier("full", input.full),
  };
}

/** Exported for tests. Ensures undefined/invalid persisted state yields full defaults. Never returns {} or partial state. */
export function migrateSettingsState(
  persisted: unknown,
  version: number
): Record<string, unknown> {
  const p = persisted as Record<string, unknown> | undefined;
  if (!p || typeof p !== "object") {
    return { ...MIGRATE_DEFAULTS };
  }
  const base = version < 2 && !("webSearchEnabled" in p)
    ? { ...MIGRATE_DEFAULTS, ...p, webSearchEnabled: true }
    : { ...MIGRATE_DEFAULTS, ...p };
  // Ensure no key is undefined (corrupted or partial persist can leave undefined)
  const out = { ...MIGRATE_DEFAULTS } as Record<string, unknown>;
  for (const k of SETTINGS_KEYS) {
    if (base[k] !== undefined) out[k] = base[k];
  }
  if (version < 6) {
    const legacyStandardModelId = normalizeModelIdForTier(
      "standard",
      (p as { standardModelId?: unknown }).standardModelId
    );
    out.tierModelIds = {
      ...MIGRATE_DEFAULTS.tierModelIds,
      standard: legacyStandardModelId,
    };
  } else {
    out.tierModelIds = normalizeTierModelIds(out.tierModelIds);
  }
  out.tierModelIds = normalizeTierModelIds(out.tierModelIds);
  if (version < 8 && out.hasCompletedOnboarding) {
    // 0.14.0 made photo models the tier defaults. Someone already set up has the old default
    // downloaded (stored as null = "tier default"), so pin it rather than ask for a new download.
    const ids = out.tierModelIds as TierModelIds;
    out.tierModelIds = {
      lite: ids.lite ?? OLD_TIER_DEFAULT_IDS.lite,
      standard: ids.standard ?? OLD_TIER_DEFAULT_IDS.standard,
      full: ids.full ?? OLD_TIER_DEFAULT_IDS.full,
    };
  }
  if (version < 9 && out.hasCompletedOnboarding && out.selectedTier === "full") {
    // 0.15.0 made Gemma 4 E2B multimodal Smartest's default. Someone already on Smartest has the old default
    // downloaded (null = "tier default"), so keep them on it rather than ask for a 4.2 GB download.
    const ids = out.tierModelIds as TierModelIds;
    out.tierModelIds = { ...ids, full: ids.full ?? PREVIOUS_FULL_DEFAULT_ID };
  }
  out.persistChatHistory = Boolean(out.persistChatHistory);
  out.showTechnicalDetails = Boolean(out.showTechnicalDetails);
  out.askedForOnTimeReminders = Boolean(out.askedForOnTimeReminders);
  return out;
}

/**
 * Exported for tests. Secure storage that never rejects. If the Keychain/Keystore read fails
 * (iOS -34018 missing entitlement, or errSecInteractionNotAllowed when the app wakes in the
 * background while the phone is locked), zustand's persist would never finish hydrating and the
 * index screen would spin forever, so the read falls back to defaults.
 *
 * A failed read doesn't mean nothing is saved, so after one, writes are skipped for the rest of the
 * session: saving the defaults would overwrite the user's real settings. They load normally on the
 * next launch. A failed write only means that change isn't remembered.
 */
export function createSecureStorage() {
  let readFailed = false;
  const skipWrite = () => {
    if (readFailed) console.warn("[OfflineMate] Not saving settings: the saved ones couldn't be read this session.");
    return readFailed;
  };
  return {
    getItem: async (name: string) => {
      try {
        return await SecureStore.getItemAsync(name);
      } catch (e) {
        readFailed = true;
        console.warn("[OfflineMate] Could not read settings, using defaults for this session:", e);
        return null;
      }
    },
    setItem: async (name: string, value: string) => {
      if (skipWrite()) return;
      try {
        await SecureStore.setItemAsync(name, value);
      } catch (e) {
        console.warn("[OfflineMate] Could not save settings:", e);
      }
    },
    removeItem: async (name: string) => {
      if (skipWrite()) return;
      try {
        await SecureStore.deleteItemAsync(name);
      } catch (e) {
        console.warn("[OfflineMate] Could not clear settings:", e);
      }
    },
  };
}

const secureStorage = createSecureStorage();

interface SettingsState {
  selectedTier: ModelTier;
  /** Per-tier selected model id; null means tier primary. */
  tierModelIds: TierModelIds;
  voiceEnabled: boolean;
  webSearchEnabled: boolean;
  hasCompletedOnboarding: boolean;
  persistChatHistory: boolean;
  /** Reply speed, model ids and tool ids in the UI. Off by default. */
  showTechnicalDetails: boolean;
  /** Android: the exact-alarm explanation was shown. It's shown once; after that, replies and Settings point to it. */
  askedForOnTimeReminders: boolean;
  setSelectedTier: (tier: ModelTier) => void;
  setTierModelId: (tier: ModelTier, modelId: string | null) => void;
  setVoiceEnabled: (enabled: boolean) => void;
  setWebSearchEnabled: (enabled: boolean) => void;
  setPersistChatHistory: (enabled: boolean) => void;
  setShowTechnicalDetails: (enabled: boolean) => void;
  setAskedForOnTimeReminders: (asked: boolean) => void;
  completeOnboarding: () => void;
  resetOnboarding: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      selectedTier: "standard" as ModelTier,
      tierModelIds: { ...MIGRATE_DEFAULTS.tierModelIds },
      voiceEnabled: false,
      webSearchEnabled: true,
      hasCompletedOnboarding: false,
      persistChatHistory: false,
      showTechnicalDetails: false,
      askedForOnTimeReminders: false,
      setSelectedTier: (tier: ModelTier) => set({ selectedTier: tier }),
      setTierModelId: (tier: ModelTier, modelId: string | null) => set((state) => ({
        tierModelIds: {
          ...state.tierModelIds,
          [tier]: normalizeModelIdForTier(tier, modelId),
        },
      })),
      setVoiceEnabled: (voiceEnabled: boolean) => set({ voiceEnabled }),
      setWebSearchEnabled: (webSearchEnabled: boolean) => set({ webSearchEnabled }),
      setPersistChatHistory: (persistChatHistory: boolean) => set({ persistChatHistory }),
      setShowTechnicalDetails: (showTechnicalDetails: boolean) => set({ showTechnicalDetails }),
      setAskedForOnTimeReminders: (askedForOnTimeReminders: boolean) => set({ askedForOnTimeReminders }),
      completeOnboarding: () => set({ hasCompletedOnboarding: true }),
      resetOnboarding: () => set({ hasCompletedOnboarding: false }),
    }),
    {
      name: "offlinemate-settings",
      storage: createJSONStorage(() => secureStorage),
      version: 9,
      migrate: migrateSettingsState,
      partialize: (s) => ({
        selectedTier: s.selectedTier,
        tierModelIds: s.tierModelIds,
        voiceEnabled: s.voiceEnabled,
        webSearchEnabled: s.webSearchEnabled,
        hasCompletedOnboarding: s.hasCompletedOnboarding,
        persistChatHistory: s.persistChatHistory,
        showTechnicalDetails: s.showTechnicalDetails,
        askedForOnTimeReminders: s.askedForOnTimeReminders,
      }),
    },
  ),
);

