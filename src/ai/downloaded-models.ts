import * as FileSystem from "expo-file-system/legacy";
import { aiModelsSupported } from "@/ai/ai-support";
import { deleteExecutorchCopy } from "@/ai/executorch-download";
import {
  getTierChatAssetReadiness,
  getTierChatAssets,
  hasActiveDownloads,
  type AssetToDownload,
} from "@/ai/model-manager";
import {
  getModelsForTier,
  getTierSpec,
  MODEL_TIERS,
  modelDisplayName,
  modelSupportsVision,
  resolveModelForTier,
} from "@/ai/model-registry";
import type { ModelTier } from "@/types/assistant";
import { pickDownloadedTier } from "@/utils/tier-recommendation";

/** The size chat uses and the model chosen for each size (from Settings). */
export interface AssistantChoice {
  selectedTier: ModelTier;
  tierModelIds: Partial<Record<ModelTier, string | null>>;
}

export interface DownloadedModel {
  id: string;
  name: string;
  /** "Balanced, Smartest": sizes can share one model, which is one set of files. */
  sizes: string;
  bytes: number;
  supportsVision: boolean;
  /** The model chat answers with; it can't be deleted. */
  inUse: boolean;
}

interface Entry {
  id: string;
  tiers: ModelTier[];
  assets: AssetToDownload[];
}

/** Every model once, with its chat files. Voice typing and notes search files are shared, so they're never included. */
function allModels(): Entry[] {
  const byId = new Map<string, Entry>();
  for (const { key: tier, primary } of MODEL_TIERS) {
    for (const model of getModelsForTier(tier)) {
      const known = byId.get(model.id);
      if (known) known.tiers.push(tier);
      else {
        const assets = getTierChatAssets(tier, model.id === primary.id ? null : model.id);
        byId.set(model.id, { id: model.id, tiers: [tier], assets });
      }
    }
  }
  return [...byId.values()];
}

/**
 * The model chat answers with: the chosen one, or the nearest size's when that isn't downloaded (the
 * same rule as chat, `pickDownloadedTier`). Null when none is complete, or when this phone can't run
 * any, so nothing needs protecting.
 */
async function modelInUse({ selectedTier, tierModelIds }: AssistantChoice): Promise<string | null> {
  if (!aiModelsSupported()) return null;
  const isReady = async (tier: ModelTier) => {
    const { ready, presentAssets } = await getTierChatAssetReadiness(tier, tierModelIds[tier] ?? null);
    return ready && presentAssets.length > 0;
  };
  const tier = await pickDownloadedTier(selectedTier, isReady);
  return (await isReady(tier)) ? resolveModelForTier(tier, tierModelIds[tier]).id : null;
}

async function sizeOnPhone(path: string): Promise<number | null> {
  const info = await FileSystem.getInfoAsync(path);
  return info.exists ? ("size" in info && typeof info.size === "number" ? info.size : 0) : null;
}

/** Models whose main file is on the phone, even if a small file is missing: the one in use first, then the biggest. */
export async function getDownloadedModels(choice: AssistantChoice): Promise<DownloadedModel[]> {
  const inUseId = await modelInUse(choice);
  const found = await Promise.all(
    allModels().map(async ({ id, tiers, assets }): Promise<DownloadedModel | null> => {
      const sizes = await Promise.all(assets.map((a) => sizeOnPhone(a.destination)));
      const weights = assets.findIndex((a) => a.id === `${id}-model`);
      if (weights < 0 || sizes[weights] === null) return null;
      const model = resolveModelForTier(tiers[0]!, id);
      return {
        id,
        name: modelDisplayName(model),
        sizes: tiers.map((tier) => getTierSpec(tier).label).join(", "),
        bytes: sizes.reduce<number>((total, size) => total + (size ?? 0), 0),
        supportsVision: modelSupportsVision(model),
        inUse: id === inUseId,
      };
    }),
  );
  return found
    .filter((model): model is DownloadedModel => model !== null)
    .sort((a, b) => Number(b.inUse) - Number(a.inUse) || b.bytes - a.bytes);
}

/**
 * Deletes a model's files. Checks again what's in use at that moment, not when the list was shown,
 * and keeps any file another model on the phone also uses. Returns false when it mustn't be deleted.
 */
export async function deleteDownloadedModel(id: string, choice: AssistantChoice): Promise<boolean> {
  if (hasActiveDownloads()) return false;
  const downloaded = await getDownloadedModels(choice);
  const target = downloaded.find((model) => model.id === id);
  if (!target || target.inUse) return false;

  const models = allModels();
  const others = new Set(downloaded.filter((m) => m.id !== id).map((m) => m.id));
  const shared = new Set(models.filter((m) => others.has(m.id)).flatMap((m) => m.assets.map((a) => a.destination)));
  const assets = (models.find((m) => m.id === id)?.assets ?? []).filter((a) => !shared.has(a.destination));
  await Promise.all(assets.map((a) => FileSystem.deleteAsync(a.destination, { idempotent: true })));
  // ExecuTorch may keep its own copy of the main file; deleting only ours would free less than shown.
  const weights = assets.find((a) => a.id === `${id}-model`);
  if (weights) await deleteExecutorchCopy(weights.url);
  console.log("[OfflineMate] Deleted model:", id, target.bytes);
  return true;
}
