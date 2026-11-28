import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDownloadedModel, getDownloadedModels } from "@/ai/downloaded-models";
import { attachExecutorchDelete } from "@/ai/executorch-download";
import {
  checkDownloadPreflight,
  getTierAssets,
  getTierChatAssets,
  separateGemmaPhotoModel,
  setResumePartialDownloads,
} from "@/ai/model-manager";
import { getModelsForTier, getTierSpec, MODEL_TIERS } from "@/ai/model-registry";
import type { ModelTier } from "@/types/assistant";
import { notEnoughSpaceMessage } from "@/utils/download-format";

const MB = 1024 * 1024;

/** Files on the phone: path → size. */
const disk = vi.hoisted(() => new Map<string, number>());

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///data/",
  getInfoAsync: vi.fn(async (path: string) =>
    path.endsWith("/models") ? { exists: true } : disk.has(path) ? { exists: true, size: disk.get(path) } : { exists: false },
  ),
  readDirectoryAsync: vi.fn(async () => [...disk.keys()].map((path) => path.split("/").pop()!)),
  deleteAsync: vi.fn(async (path: string) => void disk.delete(path)),
  moveAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    disk.set(to, disk.get(from)!);
    disk.delete(from);
  }),
  getFreeDiskStorageAsync: vi.fn(async () => 2800 * 1024 * 1024),
}));

// The shared stub gives most models no web address, so they'd have no files. Give every model its own.
vi.mock("react-native-executorch/legacy", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("src/ai/model-registry.ts", "utf8");
  const names = /import \{([\s\S]*?)\} from "react-native-executorch\/legacy"/.exec(source)![1]!.match(/[A-Z][A-Z0-9_]+/g)!;
  const runtime = (name: string) => ({
    modelSource: `https://example.com/${name}.pte`,
    tokenizerSource: `https://example.com/${name}/tokenizer.json`,
    tokenizerConfigSource: `https://example.com/${name}/tokenizer_config.json`,
    capabilities: name.includes("VL") ? ["vision"] : undefined,
  });
  return {
    ...Object.fromEntries(names.map((name) => [name, runtime(name)])),
    ALL_MINILM_L6_V2: runtime("minilm"),
    // As published: both Gemma 4 E2B models have the same file name, in different folders.
    models: {
      llm: new Proxy(
        {},
        {
          get: (_t, name) => () => ({
            ...runtime(String(name)),
            modelSource: `https://example.com/${String(name)}/gemma_4_e2b.pte`,
          }),
        },
      ),
    },
  };
});

const assetsOf = (tier: ModelTier, id: string) =>
  getTierChatAssets(tier, id === getTierSpec(tier).primary.id ? null : id);

function install(tier: ModelTier, id: string, modelMb: number) {
  for (const asset of assetsOf(tier, id)) disk.set(asset.destination, asset.id.endsWith("-model") ? modelMb * MB : MB);
}
const isInstalled = (tier: ModelTier, id: string) => assetsOf(tier, id).every((a) => disk.has(a.destination));
const ids = async (choice: Parameters<typeof getDownloadedModels>[0]) => (await getDownloadedModels(choice)).map((m) => m.id);

beforeEach(() => {
  disk.clear();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => setResumePartialDownloads(false));

describe("the downloaded models", () => {
  const light = { selectedTier: "lite" as const, tierModelIds: {} };

  it("puts the one in use first, then the biggest, with their sizes", async () => {
    install("lite", "lfm2.5-350m", 430);
    install("lite", "lfm2.5-vl-450m", 620);
    install("lite", "smollm2-360m", 1300);
    const models = await getDownloadedModels(light);
    expect(models.map((m) => [m.id, m.inUse])).toEqual([
      ["lfm2.5-vl-450m", true],
      ["smollm2-360m", false],
      ["lfm2.5-350m", false],
    ]);
    expect(models[0]).toMatchObject({ bytes: 622 * MB, sizes: "Light", supportsVision: true });
  });

  it("lists a model two sizes share once", async () => {
    install("standard", "lfm2.5-vl-1.6b", 2300);
    const models = await getDownloadedModels({ selectedTier: "standard", tierModelIds: {} });
    expect(models).toHaveLength(1);
    expect(models[0]?.sizes).toBe("Balanced, Smartest");
  });

  it("lists a model with a missing small file, so its space can be freed", async () => {
    install("lite", "lfm2.5-vl-450m", 620);
    install("lite", "smollm2-360m", 1300);
    disk.delete(assetsOf("lite", "smollm2-360m").find((a) => a.id.endsWith("-tokenizer"))!.destination);
    expect(await ids(light)).toContain("smollm2-360m");
  });

  it("doesn't list one that has only its small files", async () => {
    install("lite", "smollm2-360m", 1300);
    disk.delete(assetsOf("lite", "smollm2-360m").find((a) => a.id.endsWith("-model"))!.destination);
    expect(await ids(light)).toEqual([]);
  });

  it("knows every model in every size", () => {
    for (const { key } of MODEL_TIERS) {
      for (const model of getModelsForTier(key)) expect(assetsOf(key, model.id), model.id).toHaveLength(3);
    }
  });
});

describe("deleting a model", () => {
  const light = { selectedTier: "lite" as const, tierModelIds: {} };

  it("removes its files and ExecuTorch's copy, and nothing else", async () => {
    install("lite", "lfm2.5-vl-450m", 620);
    install("lite", "smollm2-360m", 1300);
    const others = getTierAssets("lite").filter((a) => /^(whisper|embedding)-/.test(a.id));
    for (const asset of others) disk.set(asset.destination, 80 * MB);
    const removeCopy = vi.fn(async () => undefined);
    attachExecutorchDelete(removeCopy);

    expect(await deleteDownloadedModel("smollm2-360m", light)).toBe(true);
    for (const asset of assetsOf("lite", "smollm2-360m")) expect(disk.has(asset.destination)).toBe(false);
    expect(removeCopy).toHaveBeenCalledWith(assetsOf("lite", "smollm2-360m").find((a) => a.id.endsWith("-model"))!.url);
    expect(isInstalled("lite", "lfm2.5-vl-450m")).toBe(true);
    expect(others.length).toBeGreaterThan(0);
    for (const asset of others) expect(disk.has(asset.destination), asset.id).toBe(true);
  });

  it("never deletes the one in use", async () => {
    install("lite", "lfm2.5-vl-450m", 620);
    install("lite", "smollm2-360m", 1300);
    expect(await deleteDownloadedModel("lfm2.5-vl-450m", light)).toBe(false);
    expect(isInstalled("lite", "lfm2.5-vl-450m")).toBe(true);
  });

  it("checks what's in use when deleting, not when the list was shown", async () => {
    install("lite", "lfm2.5-vl-450m", 620);
    install("lite", "smollm2-360m", 1300);
    expect((await getDownloadedModels(light)).find((m) => m.id === "smollm2-360m")?.inUse).toBe(false);
    const switched = { selectedTier: "lite" as const, tierModelIds: { lite: "smollm2-360m" } };
    expect(await deleteDownloadedModel("smollm2-360m", switched)).toBe(false);
    expect(isInstalled("lite", "smollm2-360m")).toBe(true);
  });

  it("protects a shared model whichever of its sizes is selected", async () => {
    install("standard", "lfm2.5-vl-1.6b", 2300);
    for (const selectedTier of ["standard", "full"] as const) {
      expect(await deleteDownloadedModel("lfm2.5-vl-1.6b", { selectedTier, tierModelIds: {} })).toBe(false);
    }
    expect(isInstalled("full", "lfm2.5-vl-1.6b")).toBe(true);
  });

  it("protects the model chat falls back to when the selected one isn't downloaded", async () => {
    install("lite", "lfm2.5-vl-450m", 620);
    const balanced = { selectedTier: "standard" as const, tierModelIds: {} };
    expect((await getDownloadedModels(balanced))[0]).toMatchObject({ id: "lfm2.5-vl-450m", inUse: true });
    expect(await deleteDownloadedModel("lfm2.5-vl-450m", balanced)).toBe(false);
  });

  it("still succeeds when ExecuTorch's copy can't be removed", async () => {
    install("lite", "lfm2.5-vl-450m", 620);
    install("lite", "smollm2-360m", 1300);
    attachExecutorchDelete(async () => {
      throw new Error("no");
    });
    expect(await deleteDownloadedModel("smollm2-360m", light)).toBe(true);
  });
});

describe("the two Gemma 4 E2B models, published with the same file name", () => {
  const text = () => assetsOf("standard", "gemma4-e2b").find((a) => a.id.endsWith("-model"))!;
  const photo = () => assetsOf("full", "gemma4-e2b-multimodal").find((a) => a.id.endsWith("-model"))!;
  const name = (url: string) => url.split("/").pop();

  it("no two models save to the same file", () => {
    expect(name(text().url)).toBe(name(photo().url));
    const owner = new Map<string, string>();
    for (const { key } of MODEL_TIERS) {
      for (const model of getModelsForTier(key)) {
        for (const asset of assetsOf(key, model.id)) {
          expect(owner.get(asset.destination) ?? model.id, asset.destination).toBe(model.id);
          owner.set(asset.destination, model.id);
        }
      }
    }
  });

  it("having one doesn't count as having the other, or protect it", async () => {
    install("standard", "gemma4-e2b", 2451);
    const choice = { selectedTier: "standard" as const, tierModelIds: { standard: "gemma4-e2b" } };
    expect(await ids(choice)).toEqual(["gemma4-e2b"]);
    install("full", "gemma4-e2b-multimodal", 4168);
    expect(await deleteDownloadedModel("gemma4-e2b-multimodal", choice)).toBe(true);
    expect(isInstalled("standard", "gemma4-e2b")).toBe(true);
  });

  // Real sizes: Android, iOS, XNNPACK.
  it.each([4_371_419_520, 3_180_710_400, 4_687_431_680])("renames a %i-byte photo model saved under the shared name", async (bytes) => {
    disk.set(text().destination, bytes);
    expect(await separateGemmaPhotoModel()).toBe(true);
    expect(disk.get(photo().destination)).toBe(bytes);
    expect(disk.has(text().destination)).toBe(false);
    expect(await separateGemmaPhotoModel()).toBe(false);
  });

  it.each([2_570_073_732, 2_894_305_792, 2_635_017_344])("leaves a %i-byte text model where it is", async (bytes) => {
    disk.set(text().destination, bytes);
    expect(await separateGemmaPhotoModel()).toBe(false);
    expect(disk.get(text().destination)).toBe(bytes);
  });

  it("never replaces a photo model that's already there", async () => {
    disk.set(text().destination, 4_371_419_520);
    disk.set(photo().destination, 1);
    expect(await separateGemmaPhotoModel()).toBe(false);
    expect(disk.get(photo().destination)).toBe(1);
  });
});

describe("the space check", () => {
  const assets = () => getTierChatAssets("standard");
  const model = () => assets().find((a) => a.id.endsWith("-model"))!;

  it("doesn't ask again for space an interrupted download already used", async () => {
    const before = await checkDownloadPreflight(assets());
    disk.set(`${model().destination}.part`, 2000 * MB);
    setResumePartialDownloads(true);
    const after = await checkDownloadPreflight(assets());
    expect(after.requiredFreeBytes).toBeCloseTo(before.requiredFreeBytes - 2000 * MB * 1.1, -3);
    expect(disk.has(`${model().destination}.part`)).toBe(true);
    // The size shown for the download doesn't change.
    expect(after.bytesNeeded).toBe(before.bytesNeeded);
  });

  it("removes other downloads' leftover parts before measuring", async () => {
    const other = `${assetsOf("lite", "smollm2-360m")[0]!.destination}.part`;
    disk.set(other, 1000 * MB);
    await checkDownloadPreflight(assets());
    expect(disk.has(other)).toBe(false);
  });

  it("says how much more to free, and mentions unused models only when there are some", () => {
    const withModels = notEnoughSpaceMessage(3000 * MB, 2800 * MB, 900 * MB).message;
    expect(withModels).toMatch(/Free up about 200 MB more/);
    expect(withModels).toMatch(/models you don't use, which take up 900 MB/);
    expect(notEnoughSpaceMessage(3000 * MB, 2800 * MB, 0).message).toMatch(/photos, videos or apps/);
  });
});
