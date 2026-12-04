import { beforeEach, describe, expect, it, vi } from "vitest";

/** Files on the phone: path → size. */
const disk = vi.hoisted(() => new Map<string, number>());

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///data/",
  getInfoAsync: vi.fn(async (path: string) => (disk.has(path) ? { exists: true, size: disk.get(path) } : { exists: false })),
  deleteAsync: vi.fn(async (path: string) => void disk.delete(path)),
  moveAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    disk.set(to, disk.get(from)!);
    disk.delete(from);
  }),
}));

// As published for Android: both Gemma 4 E2B models default to Vulkan, under the same file name.
vi.mock("react-native-executorch/legacy", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("src/ai/model-registry.ts", "utf8");
  const names = /import \{([\s\S]*?)\} from "react-native-executorch\/legacy"/.exec(source)![1]!.match(/[A-Z][A-Z0-9_]+/g)!;
  const runtime = (name: string, model = `https://example.com/${name}.pte`) => ({
    modelSource: model,
    tokenizerSource: `https://example.com/${name}/tokenizer.json`,
    tokenizerConfigSource: `https://example.com/${name}/tokenizer_config.json`,
  });
  const gemma = (repo: string) => (opts?: { backend?: string }) => {
    const backend = opts?.backend ?? "vulkan";
    return runtime(repo, `https://example.com/${repo}/e2b/${backend}/gemma_4_e2b_${backend}_8da4w.pte`);
  };
  return {
    ...Object.fromEntries(names.map((name) => [name, runtime(name)])),
    ALL_MINILM_L6_V2: runtime("minilm"),
    models: { llm: { gemma4_e2b: gemma("gemma-4"), gemma4_e2b_multimodal: gemma("gemma-4-multimodal") } },
  };
});

const { getTierAssets, separateGemmaPhotoModel } = await import("@/ai/model-manager");
const { GEMMA_PHOTO_USES_XNNPACK, GEMMA_TEXT_USES_XNNPACK, getModelsForTier } = await import("@/ai/model-registry");

const modelAsset = (tier: "standard" | "full", id: string) => getTierAssets(tier, id).find((a) => a.id === `${id}-model`)!;
const text = () => modelAsset("standard", "gemma4-e2b");
const photo = () => modelAsset("full", "gemma4-e2b-multimodal");
const OLD_PHOTO = "file:///data/models/gemma4_e2b_multimodal.pte";
const OLD_TEXT = "file:///data/models/gemma_4_e2b_vulkan_8da4w.pte";

describe("Gemma 4 E2B on Android", () => {
  beforeEach(() => disk.clear());

  it("downloads the XNNPACK export under its own name, not the Vulkan one that crashes", () => {
    expect(GEMMA_PHOTO_USES_XNNPACK).toBe(true);
    expect(photo().url).toContain("/xnnpack/");
    expect(photo().destination).toBe("file:///data/models/gemma4_e2b_multimodal_xnnpack.pte");
    expect(new Set([text().destination, photo().destination, OLD_PHOTO, OLD_TEXT]).size).toBe(4);
    expect(getModelsForTier("full").find((m) => m.id === "gemma4-e2b-multimodal")?.estimatedSizeMb).toBe(4470);
  });

  it("downloads the text model's XNNPACK export too, not the Vulkan one that crashes", () => {
    expect(GEMMA_TEXT_USES_XNNPACK).toBe(true);
    expect(text().url).toContain("/xnnpack/");
    expect(text().destination).toBe("file:///data/models/gemma_4_e2b_xnnpack_8da4w.pte");
    expect(getModelsForTier("standard").find((m) => m.id === "gemma4-e2b")?.estimatedSizeMb).toBe(3066);
  });

  it("deletes the Vulkan text model saved before 0.15.0", async () => {
    disk.set(OLD_TEXT, 2_956_364_036);
    expect(await separateGemmaPhotoModel()).toBe(false);
    expect(disk.has(OLD_TEXT)).toBe(false);
  });

  it("deletes the Vulkan photo model saved before 0.15.0", async () => {
    disk.set(OLD_PHOTO, 4_371_419_520);
    expect(await separateGemmaPhotoModel()).toBe(false);
    expect(disk.has(OLD_PHOTO)).toBe(false);
  });

  it("deletes a Vulkan photo model saved under the text model's name, without renaming it", async () => {
    disk.set(OLD_TEXT, 4_371_419_520);
    expect(await separateGemmaPhotoModel()).toBe(false);
    expect(disk.has(OLD_TEXT)).toBe(false);
    expect(disk.has(photo().destination)).toBe(false);
  });

  it("keeps both XNNPACK models, though the text one is over 3 GB like a photo model", async () => {
    disk.set(text().destination, 3_215_277_312);
    disk.set(photo().destination, 4_687_431_680);
    expect(await separateGemmaPhotoModel()).toBe(false);
    expect(disk.get(text().destination)).toBe(3_215_277_312);
    expect(disk.get(photo().destination)).toBe(4_687_431_680);
  });
});
