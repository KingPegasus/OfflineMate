import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LLMModule, TextEmbeddingsModule } from "react-native-executorch/legacy";
import {
  aiModelsSupported,
  setAiModelsSupported,
  UNSUPPORTED_PHONE_MESSAGE,
  UNSUPPORTED_PHONE_TITLE,
} from "@/ai/ai-support";
import { deleteDownloadedModel, getDownloadedModels } from "@/ai/downloaded-models";
import { LLMEngine } from "@/ai/llm-engine";
import {
  downloadTierChatAndVoice,
  downloadTierChatModel,
  downloadTierPrimaryModel,
  downloadTierVoiceModel,
  getTierChatAssets,
} from "@/ai/model-manager";
import { generateEmbedding, getEmbeddingHealthWindow } from "@/context/embeddings";
import { useDownloadStore } from "@/stores/download-store";

const disk = vi.hoisted(() => new Set<string>());
const fs = vi.hoisted(() => ({
  documentDirectory: "file:///data/app/files/",
  getInfoAsync: vi.fn(async (path: string) => (disk.has(path) ? { exists: true, size: 1e12 } : { exists: path.endsWith("/models") })),
  makeDirectoryAsync: vi.fn(async () => undefined),
  deleteAsync: vi.fn(async (path: string) => void disk.delete(path)),
  moveAsync: vi.fn(async () => undefined),
  readDirectoryAsync: vi.fn(async () => []),
  createDownloadResumable: vi.fn((_url: string, uri: string) => ({ downloadAsync: async () => ({ uri, status: 200 }) })),
}));
vi.mock("expo-file-system/legacy", () => fs);

// The shared stub gives models no web address, so they'd have no files and nothing would be blocked.
vi.mock("react-native-executorch/legacy", async () => {
  const { readFileSync: readSource } = await import("node:fs");
  const source = readSource("src/ai/model-registry.ts", "utf8");
  const names = /import \{([\s\S]*?)\} from "react-native-executorch\/legacy"/.exec(source)![1]!.match(/[A-Z][A-Z0-9_]+/g)!;
  const runtime = (name: string) => ({
    modelSource: `https://example.com/${name}.pte`,
    tokenizerSource: `https://example.com/${name}/tokenizer.json`,
    tokenizerConfigSource: `https://example.com/${name}/tokenizer_config.json`,
  });
  return {
    ...Object.fromEntries(names.map((name) => [name, runtime(name)])),
    ALL_MINILM_L6_V2: runtime("minilm"),
    models: { llm: new Proxy({}, { get: (_t, name) => () => runtime(String(name)) }) },
    LLMModule: { fromModelName: vi.fn() },
    TextEmbeddingsModule: { fromModelName: vi.fn() },
  };
});

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

beforeEach(() => {
  disk.clear();
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  setAiModelsSupported(false);
});
afterEach(() => {
  setAiModelsSupported(true);
  vi.restoreAllMocks();
});

describe("a phone that can't run the AI models", () => {
  it("has files it would otherwise download (so the checks below mean something)", () => {
    expect(getTierChatAssets("lite")).toHaveLength(3);
  });

  const downloads: [string, () => Promise<unknown>][] = [
    ["setup", () => downloadTierPrimaryModel("lite")],
    ["Settings", () => downloadTierChatAndVoice("lite", null)],
    ["re-download", () => downloadTierChatAndVoice("lite", null, undefined, { redownload: true })],
    ["missing files in Chat", () => downloadTierChatModel("lite")],
    ["voice typing", () => downloadTierVoiceModel("lite")],
  ];
  it.each(downloads)("downloads nothing: %s", async (_name, download) => {
    await expect(download()).rejects.toThrow(UNSUPPORTED_PHONE_TITLE);
    expect(fs.createDownloadResumable).not.toHaveBeenCalled();
    expect(useDownloadStore.getState().downloads).toEqual([]);
  });

  it("doesn't load a chat model", async () => {
    const load = vi.mocked(LLMModule.fromModelName);
    await expect(new LLMEngine().initialize("lite")).rejects.toThrow(UNSUPPORTED_PHONE_TITLE);
    expect(load).not.toHaveBeenCalled();
  });

  it("uses the simple search data, without ExecuTorch downloading its 91 MB model", async () => {
    const load = vi.mocked(TextEmbeddingsModule.fromModelName);
    expect(await generateEmbedding("buy milk on a 32-bit phone")).toHaveLength(384);
    expect(load).not.toHaveBeenCalled();
    expect(getEmbeddingHealthWindow().lastEmbeddingMode).toBe("fallback");
  });

  it("lets every downloaded model be deleted, even the chosen one", async () => {
    const choice = { selectedTier: "lite" as const, tierModelIds: {} };
    for (const asset of getTierChatAssets("lite")) disk.add(asset.destination);
    setAiModelsSupported(true);
    const [model] = await getDownloadedModels(choice);
    expect(model?.inUse).toBe(true);
    setAiModelsSupported(false);
    expect((await getDownloadedModels(choice))[0]?.inUse).toBe(false);
    expect(await deleteDownloadedModel(model!.id, choice)).toBe(true);
    expect(await getDownloadedModels(choice)).toEqual([]);
  });

  it("explains it in plain words, without claiming to know the cause", () => {
    const text = `${UNSUPPORTED_PHONE_TITLE} ${UNSUPPORTED_PHONE_MESSAGE}`;
    expect(text).toMatch(/usually because.*32-bit.*Downloading a model won't help.*Notes tab/s);
    expect(text).not.toMatch(/ExecuTorch|ABI|armeabi|runtime/i);
  });
});

describe("a supported phone", () => {
  it("still downloads", async () => {
    setAiModelsSupported(true);
    expect(aiModelsSupported()).toBe(true);
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable).toHaveBeenCalled();
  });
});

describe("the screens", () => {
  it("ask ExecuTorch at start, and only Android can be unsupported", () => {
    const layout = read("app/_layout.tsx");
    expect(layout).toContain("isAvailable as executorchAvailable");
    expect(layout).toContain('setAiModelsSupported(Platform.OS !== "android" || executorchAvailable);');
  });

  it.each(["app/onboarding.tsx", "app/(tabs)/chat.tsx", "app/(tabs)/settings.tsx", "app/(tabs)/tools.tsx"])(
    "%s shows the explanation",
    (screen) => {
      expect(read(screen)).toContain("<UnsupportedPhoneNotice");
      expect(read(screen)).toContain("aiModelsSupported()");
    },
  );

  it("Chat leaves out the message box, whose mic button loads the speech model", () => {
    expect(read("app/(tabs)/chat.tsx")).toMatch(/\{canChat \? \(\s*<ComposerKeyboardView[\s\S]*<ChatComposer[\s\S]*<\/ComposerKeyboardView>\s*\) : null\}/);
    // The mic button is only in the message box.
    for (const screen of ["app/(tabs)/chat.tsx", "app/(tabs)/notes.tsx", "app/(tabs)/tools.tsx"]) {
      expect(read(screen)).not.toContain("<VoiceButton");
    }
  });

  it("setup returns before its download button", () => {
    const setup = read("app/onboarding.tsx");
    expect(setup.indexOf("if (!aiModelsSupported())")).toBeGreaterThan(0);
    expect(setup.indexOf("if (!aiModelsSupported())")).toBeLessThan(setup.indexOf("<ModelDownloader"));
  });

  it("deleting a model only mentions downloading it again where it can run", () => {
    expect(read("src/hooks/useDeleteModel.ts")).toContain('(aiModelsSupported() ? " To use this model again');
  });

  it("every download screen's shared check refuses first", () => {
    const hook = read("src/hooks/useModelDownload.ts");
    expect(hook.indexOf("if (!aiModelsSupported())")).toBeLessThan(hook.indexOf("await checkDownloadPreflight("));
  });
});

describe("the Notes tab", () => {
  it("reads the notes again each time it's shown", () => {
    const notes = read("app/(tabs)/notes.tsx");
    const refresh = notes.search(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*setRefreshKey\(\(k\) => k \+ 1\);/);
    expect(refresh).toBeGreaterThan(0);
    expect(refresh).toBeLessThan(notes.indexOf("const notes = listNotes(20);"));
  });
});
