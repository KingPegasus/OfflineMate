import * as SecureStore from "expo-secure-store";
import { createSecureStorage, migrateSettingsState, useSettingsStore } from "@/stores/settings-store";

describe("secureStorage", () => {
  const keychainError = Object.assign(new Error("Keychain access failed: A required entitlement is not present."), {
    code: "-34018",
  });

  it("returns null instead of rejecting when the read fails, so hydration can finish", async () => {
    const storage = createSecureStorage();
    vi.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(keychainError);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(storage.getItem("offlinemate-settings")).resolves.toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it("after a failed read, never writes, so the real saved settings aren't overwritten with defaults", async () => {
    const storage = createSecureStorage();
    vi.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(keychainError);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await storage.getItem("offlinemate-settings");
    await expect(storage.setItem("offlinemate-settings", '{"hasCompletedOnboarding":false}')).resolves.toBeUndefined();
    await expect(storage.removeItem("offlinemate-settings")).resolves.toBeUndefined();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it("does not reject when a write or delete fails", async () => {
    const storage = createSecureStorage();
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(keychainError);
    vi.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(keychainError);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(storage.setItem("offlinemate-settings", "{}")).resolves.toBeUndefined();
    await expect(storage.removeItem("offlinemate-settings")).resolves.toBeUndefined();
  });

  it("passes values through when the store works", async () => {
    const storage = createSecureStorage();
    await storage.setItem("roundtrip", "value");
    await expect(storage.getItem("roundtrip")).resolves.toBe("value");
    await storage.removeItem("roundtrip");
    await expect(storage.getItem("roundtrip")).resolves.toBeNull();
  });
});

describe("settings store", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      selectedTier: "standard",
      tierModelIds: { lite: null, standard: null, full: null },
      voiceEnabled: false,
      webSearchEnabled: true,
      hasCompletedOnboarding: false,
      persistChatHistory: false,
      showTechnicalDetails: false,
      askedForOnTimeReminders: false,
    });
  });

  it("updates selected tier", () => {
    useSettingsStore.getState().setSelectedTier("full");
    expect(useSettingsStore.getState().selectedTier).toBe("full");
  });

  it("updates model id per tier", () => {
    useSettingsStore.getState().setTierModelId("standard", "minicpm5-2b");
    expect(useSettingsStore.getState().tierModelIds.standard).toBe("minicpm5-2b");
    useSettingsStore.getState().setTierModelId("standard", "invalid");
    expect(useSettingsStore.getState().tierModelIds.standard).toBe(null);
    useSettingsStore.getState().setTierModelId("full", "lfm2.5-2.6b");
    expect(useSettingsStore.getState().tierModelIds.full).toBe("lfm2.5-2.6b");
    useSettingsStore.getState().setTierModelId("full", "llama3.2-3b");
    expect(useSettingsStore.getState().tierModelIds.full).toBe(null);
  });

  it("completes onboarding", () => {
    useSettingsStore.getState().completeOnboarding();
    expect(useSettingsStore.getState().hasCompletedOnboarding).toBe(true);
  });
});

describe("migrateSettingsState", () => {
  it("returns full defaults when persisted is undefined", () => {
    const result = migrateSettingsState(undefined, 6);
    expect(result).toEqual({
      selectedTier: "standard",
      tierModelIds: { lite: null, standard: null, full: null },
      voiceEnabled: false,
      webSearchEnabled: true,
      hasCompletedOnboarding: false,
      persistChatHistory: false,
      showTechnicalDetails: false,
      askedForOnTimeReminders: false,
    });
  });

  it("returns full defaults when persisted is null", () => {
    const result = migrateSettingsState(null, 6);
    expect(result).toEqual({
      selectedTier: "standard",
      tierModelIds: { lite: null, standard: null, full: null },
      voiceEnabled: false,
      webSearchEnabled: true,
      hasCompletedOnboarding: false,
      persistChatHistory: false,
      showTechnicalDetails: false,
      askedForOnTimeReminders: false,
    });
  });

  it("returns full defaults when persisted is empty object", () => {
    const result = migrateSettingsState({}, 6);
    expect(result.selectedTier).toBe("standard");
    expect(result.tierModelIds).toEqual({ lite: null, standard: null, full: null });
    expect(result.voiceEnabled).toBe(false);
    expect(result.webSearchEnabled).toBe(true);
    expect(result.hasCompletedOnboarding).toBe(false);
    expect(result.persistChatHistory).toBe(false);
  });

  it("adds webSearchEnabled when migrating from v1", () => {
    const result = migrateSettingsState(
      { selectedTier: "lite", voiceEnabled: true, hasCompletedOnboarding: true },
      1
    );
    expect(result.webSearchEnabled).toBe(true);
    expect(result.selectedTier).toBe("lite");
    expect(result.voiceEnabled).toBe(true);
    expect(result.hasCompletedOnboarding).toBe(true);
    expect(result.persistChatHistory).toBe(false);
  });

  it("preserves existing values when version matches and state is complete", () => {
    const result = migrateSettingsState(
      {
        selectedTier: "full",
        tierModelIds: { lite: "smollm2-360m", standard: "qwen3.5-2b", full: "lfm2.5-2.6b" },
        voiceEnabled: true,
        webSearchEnabled: false,
        hasCompletedOnboarding: true,
        persistChatHistory: true,
      },
      6
    );
    expect(result).toEqual({
      selectedTier: "full",
      tierModelIds: { lite: "smollm2-360m", standard: "qwen3.5-2b", full: "lfm2.5-2.6b" },
      voiceEnabled: true,
      webSearchEnabled: false,
      hasCompletedOnboarding: true,
      persistChatHistory: true,
      showTechnicalDetails: false,
      askedForOnTimeReminders: false,
    });
  });

  it("keeps technical details off when migrating v6 settings, and keeps them on once chosen", () => {
    const v6 = { selectedTier: "lite", hasCompletedOnboarding: true, persistChatHistory: true };
    expect(migrateSettingsState(v6, 6).showTechnicalDetails).toBe(false);
    expect(migrateSettingsState({ ...v6, showTechnicalDetails: true }, 7).showTechnicalDetails).toBe(true);
  });

  it("migrates standardModelId from v5 into tierModelIds.standard", () => {
    const result = migrateSettingsState(
      {
        selectedTier: "standard",
        standardModelId: "qwen3.5-2b",
        voiceEnabled: true,
        webSearchEnabled: false,
        hasCompletedOnboarding: true,
        persistChatHistory: true,
      },
      5
    );
    expect(result.tierModelIds).toEqual({ lite: "smollm2-135m", standard: "qwen3.5-2b", full: null });
    expect(result.selectedTier).toBe("standard");
  });

  it("keeps people who finished setup before 0.14.0 on the text-only defaults they downloaded", () => {
    const v7 = {
      selectedTier: "standard",
      tierModelIds: { lite: null, standard: null, full: "lfm2.5-2.6b" },
      hasCompletedOnboarding: true,
    };
    // Balanced's old default, Gemma 4 E2B, was removed in 0.15.0, so those people get Balanced's default.
    expect(migrateSettingsState(v7, 7).tierModelIds).toEqual({
      lite: "smollm2-135m",
      standard: null,
      full: "lfm2.5-2.6b",
    });
  });

  it("moves anyone using a removed model (Gemma 4 E2B, Llama 3.2) to the size's default", () => {
    const v8 = {
      selectedTier: "standard",
      tierModelIds: { lite: "smollm2-360m", standard: "gemma4-e2b", full: "gemma4-e2b-multimodal" },
      hasCompletedOnboarding: true,
    };
    expect(migrateSettingsState(v8, 8).tierModelIds).toEqual({ lite: "smollm2-360m", standard: null, full: null });
    const llama = { ...v8, tierModelIds: { lite: null, standard: "llama3.2-1b", full: "llama3.2-3b" } };
    expect(migrateSettingsState(llama, 8).tierModelIds).toEqual({ lite: null, standard: null, full: null });
  });

  it("gives new installs and unfinished setups the photo-model defaults", () => {
    expect(migrateSettingsState({ hasCompletedOnboarding: false }, 7).tierModelIds).toEqual({
      lite: null,
      standard: null,
      full: null,
    });
    expect(migrateSettingsState({ hasCompletedOnboarding: true, tierModelIds: { lite: null, standard: null, full: null } }, 8).tierModelIds).toEqual({
      lite: null,
      standard: null,
      full: null,
    });
  });

  it("rejects invalid tier model ids", () => {
    const result = migrateSettingsState({ tierModelIds: { lite: "bad", standard: "bad", full: "bad" } }, 6);
    expect(result.tierModelIds).toEqual({ lite: null, standard: null, full: null });
  });

  it("replaces undefined persisted values with defaults (no broken state)", () => {
    const result = migrateSettingsState(
      { selectedTier: "lite", voiceEnabled: undefined, webSearchEnabled: undefined, chatHistoryLimit: 999 },
      6
    );
    expect(result.selectedTier).toBe("lite");
    expect(result.tierModelIds).toEqual({ lite: null, standard: null, full: null });
    expect(result.voiceEnabled).toBe(false);
    expect(result.webSearchEnabled).toBe(true);
    expect(result.hasCompletedOnboarding).toBe(false);
    expect(result.persistChatHistory).toBe(false);
    expect("chatHistoryLimit" in result).toBe(false);
  });
});
