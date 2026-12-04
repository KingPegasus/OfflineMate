import * as FileSystem from "expo-file-system/legacy";
import * as Network from "expo-network";
import { GEMMA_PHOTO_USES_XNNPACK, GEMMA_TEXT_USES_XNNPACK, resolveModelForTier } from "@/ai/model-registry";
import { assertAiModelsSupported } from "@/ai/ai-support";
import { downloadKeepAlive } from "@/ai/download-keepalive";
import { beginDownload, useDownloadStore, type DownloadKind } from "@/stores/download-store";
import type { ModelTier } from "@/types/assistant";
import { isOfflineState, isPhoneOffline } from "@/utils/network-status";
import { ALL_MINILM_L6_V2 } from "react-native-executorch/legacy";

const MODELS_DIR = `${FileSystem.documentDirectory}models`;
const WHISPER_TINY_EN_URL =
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin";
const WHISPER_BASE_EN_URL =
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin";
const SILERO_VAD_URL =
  "https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin";

export async function ensureModelsDirectory() {
  const info = await FileSystem.getInfoAsync(MODELS_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(MODELS_DIR, { intermediates: true });
  }
}

export function getModelPath(modelId: string) {
  return `${MODELS_DIR}/${modelId}.pte`;
}

export interface AssetToDownload {
  /** Download again although the file exists; the old copy is replaced only when the new one is complete. */
  replace?: boolean;
  id: string;
  url: string;
  destination: string;
  /** Plain-language name for progress text ("Chat model", "Voice model"). */
  label: string;
  /** Size used for progress and space checks until the server reports the real one. */
  estimatedBytes: number;
}

const MB = 1024 * 1024;

/** What a download screen shows: overall fraction plus bytes across every file still to fetch. */
export interface DownloadProgressDetail {
  bytesWritten: number;
  bytesTotal: number;
}

export type DownloadProgressCallback = (progress: number, label?: string, detail?: DownloadProgressDetail) => void;

export class DownloadCancelledError extends Error {
  constructor() {
    super("Download cancelled");
    this.name = "DownloadCancelledError";
  }
}

function assetLabelAndEstimate(id: string, modelSizeMb: number, tier: ModelTier): { label: string; estimatedBytes: number } {
  if (id.endsWith("-tokenizer-config")) return { label: "Tokenizer", estimatedBytes: 0.01 * MB };
  if (id === "embedding-tokenizer") return { label: "Notes search", estimatedBytes: 0.7 * MB };
  if (id.endsWith("-tokenizer")) return { label: "Tokenizer", estimatedBytes: 5 * MB };
  if (id === "embedding-model") return { label: "Notes search", estimatedBytes: 91 * MB };
  if (id === "whisper-model") return { label: "Voice model", estimatedBytes: getTierVoiceDownloadMb(tier) * MB };
  if (id === "whisper-vad-model") return { label: "Voice model", estimatedBytes: 0.9 * MB };
  return { label: "Chat model", estimatedBytes: modelSizeMb * MB };
}

function sanitizeFilename(raw: string) {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function urlToFilename(url: string) {
  const clean = url.split("?")[0];
  const basename = clean.substring(clean.lastIndexOf("/") + 1);
  return sanitizeFilename(basename || `asset-${Date.now()}.bin`);
}

const GEMMA_TEXT_ID = "gemma4-e2b";
const GEMMA_PHOTO_ID = "gemma4-e2b-multimodal";
/** The photo model's file before 0.15.0; on Android it holds the Vulkan export, which crashes as it loads. */
const OLD_GEMMA_PHOTO_FILE = "gemma4_e2b_multimodal.pte";
/** The text model's file before 0.15.0 on Android: its Vulkan export, or a photo model saved under its name. */
const OLD_GEMMA_TEXT_FILE = "gemma_4_e2b_vulkan_8da4w.pte";

/**
 * Model files are saved under their published name, but both Gemma 4 E2B models are published with
 * the same one. Since 0.12.0 each counted as the other's file, so the wrong one could load. The text
 * model keeps that name; `separateGemmaPhotoModel` renames a photo model saved under it.
 */
const MODEL_FILENAMES: Record<string, string> = {
  // Android's XNNPACK photo model gets its own name, so the Vulkan one saved before 0.15.0 never loads.
  [`${GEMMA_PHOTO_ID}-model`]: GEMMA_PHOTO_USES_XNNPACK ? "gemma4_e2b_multimodal_xnnpack.pte" : OLD_GEMMA_PHOTO_FILE,
};

export function isTokenizerAssetId(id: string) {
  return id.endsWith("-tokenizer") || id.endsWith("-tokenizer-config");
}

function asHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("http://") && !value.startsWith("https://")) return null;
  return value;
}

/** Same layout as onboarding / `downloadTierPrimaryModel` (under `documentDirectory/models/`). */
export function getTierAssets(tier: ModelTier, modelId?: string | null): AssetToDownload[] {
  const primary = resolveModelForTier(tier, modelId);
  const modelSource = asHttpUrl(primary.runtime.modelSource);
  const tokenizerSource = asHttpUrl(primary.runtime.tokenizerSource);
  const tokenizerConfigSource = asHttpUrl(primary.runtime.tokenizerConfigSource);
  const embeddingModel = asHttpUrl(ALL_MINILM_L6_V2.modelSource);
  const embeddingTokenizer = asHttpUrl(ALL_MINILM_L6_V2.tokenizerSource);
  const sttUrl = tier === "lite" ? WHISPER_TINY_EN_URL : WHISPER_BASE_EN_URL;
  const sttFile = tier === "lite" ? "whisper-tiny.en.bin" : "whisper-base.en.bin";

  const urls: { id: string; url: string }[] = [
    { id: `${primary.id}-model`, url: modelSource ?? "" },
    { id: `${primary.id}-tokenizer`, url: tokenizerSource ?? "" },
    { id: `${primary.id}-tokenizer-config`, url: tokenizerConfigSource ?? "" },
    { id: "embedding-model", url: embeddingModel ?? "" },
    { id: "embedding-tokenizer", url: embeddingTokenizer ?? "" },
    { id: "whisper-model", url: sttUrl },
    { id: "whisper-vad-model", url: SILERO_VAD_URL },
  ].filter((it) => it.url.length > 0);

  return urls.map((it) => ({
    id: it.id,
    url: it.url,
    ...assetLabelAndEstimate(it.id, primary.estimatedSizeMb, tier),
    destination: `${MODELS_DIR}/${
      it.id === "whisper-model"
        ? sttFile
        : it.id === "whisper-vad-model"
          ? "ggml-silero-v6.2.0.bin"
          : isTokenizerAssetId(it.id)
            ? // Every model publishes `tokenizer.json` / `tokenizer_config.json`; key by asset id so
              // alternates (and the embedding model) never reuse another model's tokenizer file.
              sanitizeFilename(`${it.id}.json`)
            : (MODEL_FILENAMES[it.id] ?? urlToFilename(it.url))
    }`,
  }));
}

export interface TierAssetReadiness {
  ready: boolean;
  missingAssets: AssetToDownload[];
  presentAssets: AssetToDownload[];
}

function isChatCriticalAsset(assetId: string, primaryModelId: string) {
  return (
    assetId === `${primaryModelId}-model` ||
    assetId === `${primaryModelId}-tokenizer` ||
    assetId === `${primaryModelId}-tokenizer-config`
  );
}

/**
 * Assets required for text generation in chat. Voice and other optional assets are excluded.
 */
export function getTierChatAssets(tier: ModelTier, modelId?: string | null): AssetToDownload[] {
  const activeId = resolveModelForTier(tier, modelId).id;
  return getTierAssets(tier, modelId).filter((asset) => isChatCriticalAsset(asset.id, activeId));
}

/**
 * Verifies whether all required assets for a tier already exist on device.
 * Used by chat preflight to avoid confusing "load failed" errors when onboarding was skipped.
 */
export async function getTierAssetReadiness(
  tier: ModelTier,
  modelId?: string | null,
): Promise<TierAssetReadiness> {
  await ensureModelsDirectory();
  const assets = getTierAssets(tier, modelId);
  const checks = await Promise.all(
    assets.map(async (asset) => ({
      asset,
      info: await FileSystem.getInfoAsync(asset.destination),
    })),
  );
  const missingAssets = checks.filter((it) => !it.info.exists).map((it) => it.asset);
  const presentAssets = checks.filter((it) => it.info.exists).map((it) => it.asset);
  return {
    ready: missingAssets.length === 0,
    missingAssets,
    presentAssets,
  };
}

/** Whisper weights used for press-and-hold voice input on this tier (VAD is not used by STT). */
export function getTierVoiceAssets(tier: ModelTier): AssetToDownload[] {
  return getTierAssets(tier).filter((asset) => asset.id === "whisper-model");
}

/** Approximate Whisper download size in MB, for confirmation prompts. */
export function getTierVoiceDownloadMb(tier: ModelTier) {
  return tier === "lite" ? 78 : 148;
}

export async function getTierChatAssetReadiness(
  tier: ModelTier,
  modelId?: string | null,
): Promise<TierAssetReadiness> {
  await ensureModelsDirectory();
  const assets = getTierChatAssets(tier, modelId);
  const checks = await Promise.all(
    assets.map(async (asset) => ({
      asset,
      info: await FileSystem.getInfoAsync(asset.destination),
    })),
  );
  const missingAssets = checks.filter((it) => !it.info.exists).map((it) => it.asset);
  const presentAssets = checks.filter((it) => it.info.exists).map((it) => it.asset);
  return {
    ready: missingAssets.length === 0,
    missingAssets,
    presentAssets,
  };
}

function fileUriForLocalPath(path: string): string {
  return path.startsWith("file://") ? path : `file://${path}`;
}

/**
 * If onboarding already saved the primary LLM + tokenizer + config under `models/`,
 * return those as `file://` sources so ExecuTorch loads from disk instead of re-downloading
 * into `react-native-executorch/`.
 */
export async function resolvePrimaryRuntimeForLoad(
  tier: ModelTier,
  modelId?: string | null,
  preferOnDeviceFiles = true,
) {
  const active = resolveModelForTier(tier, modelId);
  if (!preferOnDeviceFiles) {
    return active.runtime;
  }
  const assets = getTierAssets(tier, modelId);
  const modelAsset = assets.find((a) => a.id === `${active.id}-model`);
  const tokAsset = assets.find((a) => a.id === `${active.id}-tokenizer`);
  const cfgAsset = assets.find((a) => a.id === `${active.id}-tokenizer-config`);
  if (!modelAsset || !tokAsset || !cfgAsset) {
    return active.runtime;
  }
  const [m, t, c] = await Promise.all([
    FileSystem.getInfoAsync(modelAsset.destination),
    FileSystem.getInfoAsync(tokAsset.destination),
    FileSystem.getInfoAsync(cfgAsset.destination),
  ]);
  if (!m.exists || !t.exists || !c.exists) {
    return active.runtime;
  }
  console.log("[OfflineMate] LLM load using onboarding model files (same copy, no second download)", {
    tier,
    modelId: active.id,
  });
  return {
    modelSource: fileUriForLocalPath(modelAsset.destination),
    tokenizerSource: fileUriForLocalPath(tokAsset.destination),
    tokenizerConfigSource: fileUriForLocalPath(cfgAsset.destination),
  };
}

const DOWNLOAD_ASSET_RETRIES = 3;
/** Attempts that moved the download on by at least this much don't count toward the retries. */
const RESUME_PROGRESS_BYTES = 1024 * 1024;
/** Backstop for a connection that keeps dropping but always gets a little further. */
const DOWNLOAD_MAX_ATTEMPTS = 25;

/**
 * Continue an interrupted download from its .part file (HTTP Range) instead of starting over.
 * Android only: there expo-file-system's resume data is the partial file's byte count, while on iOS
 * it's an opaque URLSession blob (and iOS downloads already survive the app being in the background).
 * Turned on at app start by `attachDownloadKeepAlive`.
 */
let resumePartialDownloads = false;
export function setResumePartialDownloads(on: boolean) {
  resumePartialDownloads = on;
}

/**
 * No bytes for this long cancels the attempt and continues from the .part file. Found testing 0.14.0
 * on the tablet emulator: after a dropped connection the resumed request hung for 5 minutes with no
 * data and no error (OkHttp's 60 s timeouts don't cover a hung DNS lookup), so nothing retried.
 */
export const DOWNLOAD_STALL_MS = 45_000;
const STALL_CHECK_MS = 5_000;

/**
 * How long a download waits for the phone to come back online (Android; iOS waits by itself).
 * Offline, every try fails at once, so the three retries were gone in seconds and a short drop, such
 * as a lift, ended the download (25 s offline on the tablet emulator, 0.14.0).
 */
export const OFFLINE_WAIT_MS = 120_000;
const OFFLINE_CHECK_MS = 1_000;

/** True once the phone is online again; false when it's still offline after the wait, or cancelled. */
async function waitForInternet(entry: InFlightDownload): Promise<boolean> {
  useDownloadStore.setState({ waitingForInternet: true });
  try {
    const until = Date.now() + OFFLINE_WAIT_MS;
    while (!entry.cancelled && Date.now() < until) {
      await sleep(OFFLINE_CHECK_MS);
      if (!(await isPhoneOffline())) return !entry.cancelled;
    }
    return false;
  } finally {
    useDownloadStore.setState({ waitingForInternet: false });
  }
}

/** No bytes arrived for DOWNLOAD_STALL_MS; the attempt was cancelled so it can continue. */
class DownloadStalledError extends Error {
  constructor() {
    super("Download stalled: no data for 45 seconds");
    this.name = "DownloadStalledError";
  }
}

/** The server sent the whole file again instead of the rest, so the .part file can't be continued. */
class ResumeRejectedError extends Error {
  constructor(status: number) {
    super(`Download could not continue (HTTP ${status}); starting over`);
    this.name = "ResumeRejectedError";
  }
}
const DOWNLOAD_RETRY_DELAYS_MS = [800, 2200, 4500];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Non-2xx response while downloading a model asset. */
export class DownloadHttpError extends Error {
  constructor(
    readonly assetId: string,
    readonly status: number | null,
  ) {
    super(`Download failed for ${assetId} (HTTP ${status ?? "no response"})`);
    this.name = "DownloadHttpError";
  }
}

/** HF often redirects to xethub; DNS can fail transiently on some networks / emulators. */
function isTransientDownloadFailure(err: unknown): boolean {
  if (err instanceof ResumeRejectedError || err instanceof DownloadStalledError) return true;
  if (err instanceof DownloadHttpError) {
    // Rate limits, request timeouts and server/CDN errors usually clear on retry; 4xx like 404 do not.
    return err.status === null || err.status === 408 || err.status === 429 || err.status >= 500;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes("resolve") ||
    lower.includes("hostname") ||
    lower.includes("network") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("connection") ||
    lower.includes("unreachable") ||
    lower.includes("failed to connect") ||
    lower.includes("econnrefused") ||
    lower.includes("etimedout") ||
    lower.includes("enotfound")
  );
}

const PART_SUFFIX = ".part";

type BytesListener = (bytesWritten: number, bytesTotal: number) => void;

interface InFlightDownload {
  promise: Promise<string>;
  listeners: Set<BytesListener>;
  task?: FileSystem.DownloadResumable;
  cancelled: boolean;
}

// One download per destination at a time; Settings, onboarding and voice can request the same file.
// Every caller waiting on it receives progress, not only the one that started it.
const inFlightDownloads = new Map<string, InFlightDownload>();

function downloadAsset(asset: AssetToDownload, onBytes?: BytesListener): Promise<string> {
  const existing = inFlightDownloads.get(asset.destination);
  if (existing) {
    if (onBytes) existing.listeners.add(onBytes);
    return existing.promise;
  }
  const entry: InFlightDownload = { promise: Promise.resolve(""), listeners: new Set(), cancelled: false };
  if (onBytes) entry.listeners.add(onBytes);
  entry.promise = downloadAssetOnce(asset, entry).finally(() => {
    inFlightDownloads.delete(asset.destination);
  });
  inFlightDownloads.set(asset.destination, entry);
  return entry.promise;
}

/** Whether Chat can answer with a model already on the phone: some size's chosen model is complete. */
export async function hasUsableAssistant(
  tierModelIds: Partial<Record<ModelTier, string | null>>,
): Promise<boolean> {
  for (const tier of ["lite", "standard", "full"] as const) {
    const { ready, presentAssets } = await getTierChatAssetReadiness(tier, tierModelIds[tier] ?? null);
    if (ready && presentAssets.length > 0) return true;
  }
  return false;
}

/**
 * Notes search files saved by setup. Loading from the web address instead made ExecuTorch download
 * its own second copy (about 91 MB) with nothing on screen. Null when they aren't on the phone.
 */
export async function getLocalEmbeddingSources(): Promise<{ modelSource: string; tokenizerSource: string } | null> {
  const assets = getTierAssets("lite");
  const model = assets.find((a) => a.id === "embedding-model");
  const tokenizer = assets.find((a) => a.id === "embedding-tokenizer");
  if (!model || !tokenizer) return null;
  const [m, t] = await Promise.all([
    FileSystem.getInfoAsync(model.destination),
    FileSystem.getInfoAsync(tokenizer.destination),
  ]);
  if (!m.exists || !t.exists) return null;
  return {
    modelSource: fileUriForLocalPath(model.destination),
    tokenizerSource: fileUriForLocalPath(tokenizer.destination),
  };
}

/** True while any model, tokenizer or voice file is downloading. */
export function hasActiveDownloads() {
  return inFlightDownloads.size > 0;
}

/**
 * Stops running downloads (the user tapped Cancel). Pass the destinations of the files that screen
 * started, so a voice or setup download elsewhere keeps going; with no list, every download stops.
 * Partial files are deleted; the caller's download promise rejects with DownloadCancelledError.
 */
export async function cancelActiveDownloads(destinations?: readonly string[]) {
  const wanted = destinations ? new Set(destinations) : null;
  const entries = [...inFlightDownloads.entries()]
    .filter(([destination]) => !wanted || wanted.has(destination))
    .map(([, entry]) => entry);
  for (const entry of entries) entry.cancelled = true;
  await Promise.all(entries.map((entry) => entry.task?.cancelAsync().catch(() => undefined)));
}

async function downloadAssetOnce(asset: AssetToDownload, entry: InFlightDownload): Promise<string> {
  const emit: BytesListener = (written, total) => entry.listeners.forEach((listener) => listener(written, total));
  const info = await FileSystem.getInfoAsync(asset.destination);
  if (info.exists && !asset.replace) {
    const size = "size" in info && typeof info.size === "number" ? info.size : asset.estimatedBytes;
    emit(size, size);
    return asset.destination;
  }

  console.log("[OfflineMate] Onboarding: starting asset download", { id: asset.id });

  // Write to a temp file and move it into place only when complete, so an interrupted or still
  // running download never looks "present" (ExecuTorch then fails with "File size is too small").
  const partPath = `${asset.destination}${PART_SUFFIX}`;
  let lastErr: unknown;
  // Bytes already in the .part file from an interrupted attempt; 0 starts the file over. A .part file
  // here is from this session (app start deletes older ones): a download that ran out of retries,
  // say while offline, which the user is now trying again.
  let resumeFrom = 0;
  if (resumePartialDownloads) {
    const part = await FileSystem.getInfoAsync(partPath).catch(() => null);
    resumeFrom = part?.exists && "size" in part && typeof part.size === "number" ? part.size : 0;
  }
  let failures = 0;
  for (let attempt = 1; attempt <= DOWNLOAD_MAX_ATTEMPTS; attempt++) {
    try {
      if (entry.cancelled) throw new DownloadCancelledError();
      if (resumeFrom === 0) await FileSystem.deleteAsync(partPath, { idempotent: true });
      let lastBytesAt = Date.now();
      const onEvent = (event: FileSystem.DownloadProgressData) => {
        lastBytesAt = Date.now();
        if (event.totalBytesExpectedToWrite <= 0) return;
        emit(event.totalBytesWritten, event.totalBytesExpectedToWrite);
      };
      const task =
        resumeFrom > 0
          ? FileSystem.createDownloadResumable(asset.url, partPath, {}, onEvent, String(resumeFrom))
          : FileSystem.createDownloadResumable(asset.url, partPath, {}, onEvent);
      entry.task = task;
      // Cancel may have come before there was a task to stop.
      if (entry.cancelled) throw new DownloadCancelledError();
      // Android only: it continues from the .part file. On iOS, timers pause while the app is in the
      // background (the download carries on there), so this would cancel a healthy download.
      let stalled = false;
      const watchdog = resumePartialDownloads
        ? setInterval(() => {
            if (stalled || Date.now() - lastBytesAt < DOWNLOAD_STALL_MS) return;
            stalled = true;
            task.cancelAsync().catch(() => undefined);
          }, STALL_CHECK_MS)
        : null;
      let result: Awaited<ReturnType<typeof task.downloadAsync>>;
      try {
        result = await task.downloadAsync();
      } finally {
        if (watchdog) clearInterval(watchdog);
      }
      // A cancelled task resolves with no result instead of throwing.
      if (entry.cancelled) throw new DownloadCancelledError();
      if (stalled) throw new DownloadStalledError();
      if (resumeFrom > 0 && result && result.status !== 206) {
        // 200 means the server ignored the range and the whole file was appended to the partial one.
        resumeFrom = 0;
        throw new ResumeRejectedError(result.status);
      }
      if (!result || result.status < 200 || result.status >= 300) {
        throw new DownloadHttpError(asset.id, result?.status ?? null);
      }
      // A re-download keeps the old copy until here, so cancelling or failing never loses it.
      if (asset.replace) await FileSystem.deleteAsync(asset.destination, { idempotent: true });
      await FileSystem.moveAsync({ from: partPath, to: asset.destination });
      return asset.destination;
    } catch (e) {
      lastErr = entry.cancelled ? new DownloadCancelledError() : e;
      const transient = !entry.cancelled && isTransientDownloadFailure(e);
      const before = resumeFrom;
      resumeFrom = 0;
      if (transient && resumePartialDownloads && !(e instanceof ResumeRejectedError)) {
        const part = await FileSystem.getInfoAsync(partPath).catch(() => null);
        resumeFrom = part?.exists && "size" in part && typeof part.size === "number" ? part.size : 0;
      }
      if (resumeFrom === 0) await FileSystem.deleteAsync(partPath, { idempotent: true }).catch(() => undefined);
      if (entry.cancelled) break;
      if (transient && resumePartialDownloads && attempt < DOWNLOAD_MAX_ATTEMPTS && (await isPhoneOffline())) {
        console.log("[OfflineMate] Download waiting for internet", { id: asset.id, resumeFrom });
        // Being offline isn't a failed try. Still offline after the wait: keep the part for Try again.
        if (await waitForInternet(entry)) continue;
        if (entry.cancelled) {
          lastErr = new DownloadCancelledError();
          await FileSystem.deleteAsync(partPath, { idempotent: true }).catch(() => undefined);
        }
        break;
      }
      // A dropped connection that got well past where it started is progress, not a failed try.
      if (resumeFrom - before < RESUME_PROGRESS_BYTES) failures++;
      const retry = transient && failures < DOWNLOAD_ASSET_RETRIES && attempt < DOWNLOAD_MAX_ATTEMPTS;
      console.warn(
        `[OfflineMate] Onboarding: asset download failed (attempt ${attempt}, ${failures}/${DOWNLOAD_ASSET_RETRIES} without progress)`,
        { id: asset.id, retry, resumeFrom },
        e,
      );
      if (!retry) break;
      await sleep(DOWNLOAD_RETRY_DELAYS_MS[Math.max(0, failures - 1)] ?? 2000);
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(String(lastErr ?? "Download failed"));
}

/**
 * Deletes `.part` files left by downloads that were interrupted (app killed, model abandoned) and are
 * not running now; partial models can be gigabytes. Called at app start, and before a new download
 * checks the free space, which keeps the parts of the files it will continue (`keep`).
 */
export async function cleanupStalePartFiles(keep: readonly string[] = []): Promise<number> {
  const dir = await FileSystem.getInfoAsync(MODELS_DIR);
  if (!dir.exists) return 0;
  const names = await FileSystem.readDirectoryAsync(MODELS_DIR);
  const stale = names
    .filter((name) => name.endsWith(PART_SUFFIX))
    .map((name) => `${MODELS_DIR}/${name}`)
    .filter((path) => {
      const destination = path.slice(0, -PART_SUFFIX.length);
      return !inFlightDownloads.has(destination) && !keep.includes(destination);
    });
  await Promise.all(stale.map((path) => FileSystem.deleteAsync(path, { idempotent: true })));
  if (stale.length > 0) console.log("[OfflineMate] Removed stale partial downloads:", stale.length);
  return stale.length;
}

/**
 * Between the two Gemma 4 E2B models on iOS (Hugging Face sizes, v0.9.0): text 2.89 GB, photo 3.18 GB.
 * Not used on Android, where the XNNPACK text model is 3.22 GB (v0.11.0).
 */
export const GEMMA_PHOTO_MIN_BYTES = 3_000_000_000;

/**
 * Call once at app start, before anything checks which models are here. Returns true when it renamed one.
 * On Android it instead deletes the Vulkan Gemma files saved before 0.15.0, which crash the app as they
 * load; Settings then offers the XNNPACK models as new downloads.
 */
export async function separateGemmaPhotoModel(): Promise<boolean> {
  const fileOf = (tier: ModelTier, id: string) =>
    getTierAssets(tier, id).find((asset) => asset.id === `${id}-model`)?.destination;
  const shared = fileOf("standard", GEMMA_TEXT_ID);
  const photo = fileOf("full", GEMMA_PHOTO_ID);
  if (!shared || !photo || shared === photo) return false;
  const vulkanFiles = [
    GEMMA_PHOTO_USES_XNNPACK ? `${MODELS_DIR}/${OLD_GEMMA_PHOTO_FILE}` : null,
    // Either Gemma model saved under the text model's old name is a Vulkan export.
    GEMMA_TEXT_USES_XNNPACK ? `${MODELS_DIR}/${OLD_GEMMA_TEXT_FILE}` : null,
  ].filter((path): path is string => path !== null && path !== shared && path !== photo);
  for (const path of vulkanFiles) {
    if (!(await FileSystem.getInfoAsync(path)).exists) continue;
    await FileSystem.deleteAsync(path, { idempotent: true });
    console.log("[OfflineMate] Deleted a Vulkan Gemma model:", path.substring(path.lastIndexOf("/") + 1));
  }
  // The XNNPACK text model is over GEMMA_PHOTO_MIN_BYTES too, so it must never be taken for a photo model.
  if (GEMMA_TEXT_USES_XNNPACK) return false;
  const [current, renamed] = await Promise.all([FileSystem.getInfoAsync(shared), FileSystem.getInfoAsync(photo)]);
  if (!current.exists || renamed.exists) return false;
  if (!("size" in current) || typeof current.size !== "number" || current.size < GEMMA_PHOTO_MIN_BYTES) return false;
  await FileSystem.moveAsync({ from: shared, to: photo });
  console.log("[OfflineMate] Renamed the Gemma photo model's file:", current.size);
  return true;
}

const REMOTE_SIZE_TIMEOUT_MS = 8000;

async function fetchRemoteSize(url: string): Promise<number | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REMOTE_SIZE_TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: "HEAD", signal: controller.signal });
    if (!res.ok) return null;
    // Hugging Face sends the real file size as x-linked-size when it redirects to its CDN.
    const length = Number(res.headers.get("x-linked-size") ?? res.headers.get("content-length"));
    return Number.isFinite(length) && length > 0 ? length : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * After a model fails to load, compares the on-disk weights with the server's size. A shorter local
 * file (e.g. truncated by builds before 0.7.0, which wrote downloads in place) is deleted so Settings
 * shows "Not downloaded" and offers Download now. Returns true only when a truncated file was removed;
 * false when the file looks complete, is missing, or the size can't be checked (offline).
 */
export async function removeTruncatedChatModel(tier: ModelTier, modelId?: string | null): Promise<boolean> {
  const active = resolveModelForTier(tier, modelId);
  const modelAsset = getTierChatAssets(tier, modelId).find((a) => a.id === `${active.id}-model`);
  if (!modelAsset) return false;
  const local = await FileSystem.getInfoAsync(modelAsset.destination);
  if (!local.exists || typeof local.size !== "number") return false;
  const remoteSize = await fetchRemoteSize(modelAsset.url);
  if (remoteSize === null || local.size >= remoteSize) return false;
  console.warn("[OfflineMate] Removing truncated model file", {
    id: modelAsset.id,
    localSize: local.size,
    remoteSize,
  });
  await FileSystem.deleteAsync(modelAsset.destination, { idempotent: true });
  return true;
}

/** Full onboarding download for a tier: chat model (the tier's selected one), embeddings and speech. */
export async function downloadTierPrimaryModel(
  tier: ModelTier,
  onProgress?: DownloadProgressCallback,
  modelId?: string | null,
) {
  await ensureModelsDirectory();
  const assets = getTierAssets(tier, modelId);
  console.log("[OfflineMate] Onboarding: downloadTierPrimaryModel", {
    tier,
    modelId: resolveModelForTier(tier, modelId).id,
    assetCount: assets.length,
    assetIds: assets.map((a) => a.id),
  });
  return downloadAssetList(assets, onProgress);
}

async function missingAssetsOf(assets: AssetToDownload[]) {
  const checks = await Promise.all(assets.map(async (a) => ({ a, info: await FileSystem.getInfoAsync(a.destination) })));
  return checks.filter((c) => !c.info.exists).map((c) => c.a);
}

/**
 * Bytes still to download for these files (estimates). Files already on the device count as 0,
 * except those in `replacing`, which a re-download deletes and fetches again.
 */
export async function getMissingDownloadBytes(
  assets: AssetToDownload[],
  replacing: readonly AssetToDownload[] = [],
): Promise<number> {
  const replaced = new Set(replacing.map((a) => a.destination));
  const missing = await missingAssetsOf(assets.filter((a) => !replaced.has(a.destination)));
  return [...missing, ...replacing].reduce((n, a) => n + a.estimatedBytes, 0);
}

export interface DownloadPreflight {
  bytesNeeded: number;
  freeBytes: number | null;
  /** Free space the download needs, including the room to spare and less what is already saved. */
  requiredFreeBytes: number;
  /** Download plus 10% and 200 MB headroom, so the phone isn't left completely full. */
  enoughSpace: boolean;
  onMobileData: boolean;
  offline: boolean;
}

export function requiredFreeSpace(bytesNeeded: number) {
  return bytesNeeded * 1.1 + 200 * MB;
}

export function hasEnoughSpace(bytesNeeded: number, freeBytes: number | null) {
  return freeBytes === null || freeBytes >= requiredFreeSpace(bytesNeeded);
}

/** What interrupted tries already saved of these files; a new try continues from it, so it needs no new space. */
async function savedPartBytes(assets: readonly AssetToDownload[]): Promise<number> {
  if (!resumePartialDownloads) return 0;
  const sizes = await Promise.all(
    assets.map(async (asset) => {
      const part = await FileSystem.getInfoAsync(`${asset.destination}${PART_SUFFIX}`).catch(() => null);
      const size = part?.exists && "size" in part && typeof part.size === "number" ? part.size : 0;
      return Math.min(size, asset.estimatedBytes);
    }),
  );
  return sizes.reduce((total, size) => total + size, 0);
}

/** Checked before a download starts: free storage, and whether the phone is offline or on mobile data. */
export async function checkDownloadPreflight(
  assets: AssetToDownload[],
  replacing: readonly AssetToDownload[] = [],
): Promise<DownloadPreflight> {
  const bytesNeeded = await getMissingDownloadBytes(assets, replacing);
  // Partial files left by other downloads can be gigabytes, and would count against this one.
  await cleanupStalePartFiles(assets.map((a) => a.destination)).catch(() => 0);
  const spaceNeeded = Math.max(0, bytesNeeded - (await savedPartBytes(assets)));
  let freeBytes: number | null = null;
  try {
    freeBytes = await FileSystem.getFreeDiskStorageAsync();
  } catch {
    freeBytes = null;
  }
  let onMobileData = false;
  let offline = false;
  try {
    const state = await Network.getNetworkStateAsync();
    onMobileData = state.type === Network.NetworkStateType.CELLULAR;
    offline = isOfflineState(state);
  } catch {
    // Unknown network: don't block the download.
  }
  return {
    bytesNeeded,
    freeBytes,
    requiredFreeBytes: requiredFreeSpace(spaceNeeded),
    enoughSpace: hasEnoughSpace(spaceNeeded, freeBytes),
    onMobileData,
    offline,
  };
}

/**
 * Downloads files one after another. Progress is weighted by bytes (a 2 GB model and a 3 KB config
 * no longer count the same), using each file's real size once the server reports it.
 */
async function downloadAssetList(
  assets: AssetToDownload[],
  onProgress?: DownloadProgressCallback,
  /** Files whose failure is recorded in `optionalFailures` instead of failing the whole download. */
  optionalIds: ReadonlySet<string> = new Set(),
  optionalFailures: unknown[] = [],
) {
  const results: Record<string, string> = {};
  const missing = new Set(await missingAssetsOf(assets));
  const toFetch = assets.filter((asset) => asset.replace || missing.has(asset));
  for (const asset of assets) if (!toFetch.includes(asset)) results[asset.id] = asset.destination;
  if (toFetch.length === 0) {
    onProgress?.(1, undefined, { bytesWritten: 0, bytesTotal: 0 });
    return results;
  }
  assertAiModelsSupported();
  const totals = toFetch.map((a) => a.estimatedBytes);
  let doneBytes = 0;
  const keepAliveId = `list-${++downloadListCount}`;
  // Also covers the moments between files, when there is no running file to stop.
  let cancelled = false;
  const screen = beginDownload(downloadKindOf(toFetch), async () => {
    cancelled = true;
    await cancelActiveDownloads(toFetch.map((asset) => asset.destination));
  });
  const report = (index: number, written: number) => {
    const bytesTotal = Math.max(1, totals.reduce((n, t) => n + t, 0));
    const bytesWritten = Math.min(bytesTotal, doneBytes + written);
    downloadKeepAlive.progress(keepAliveId, bytesWritten, bytesTotal);
    screen.update(bytesWritten / bytesTotal, { written: bytesWritten, total: bytesTotal }, toFetch[index]?.label);
    onProgress?.(bytesWritten / bytesTotal, toFetch[index]?.label, { bytesWritten, bytesTotal });
  };
  // Android: keeps the app running if the user switches apps mid-download (`src/ai/download-keepalive.ts`).
  downloadKeepAlive.begin(keepAliveId);
  try {
    return await fetchAssetList(toFetch, results, totals, report, optionalIds, optionalFailures, (n) => {
      doneBytes += n;
    }, () => cancelled);
  } finally {
    screen.end();
    downloadKeepAlive.end(keepAliveId);
  }
}

let downloadListCount = 0;

function downloadKindOf(assets: readonly AssetToDownload[]): DownloadKind {
  if (assets.every((a) => a.id.startsWith("whisper-"))) return "voice";
  if (assets.every((a) => a.id.startsWith("embedding-"))) return "notes";
  return "assistant";
}

async function fetchAssetList(
  toFetch: AssetToDownload[],
  results: Record<string, string>,
  totals: number[],
  report: (index: number, written: number) => void,
  optionalIds: ReadonlySet<string>,
  optionalFailures: unknown[],
  addDone: (bytes: number) => void,
  isCancelled: () => boolean,
) {
  for (let i = 0; i < toFetch.length; i++) {
    if (isCancelled()) throw new DownloadCancelledError();
    const asset = toFetch[i]!;
    report(i, 0);
    try {
      await downloadAsset(asset, (written, total) => {
        if (total > 0) totals[i] = total;
        report(i, written);
      });
      results[asset.id] = asset.destination;
    } catch (err) {
      if (!optionalIds.has(asset.id) || err instanceof DownloadCancelledError) throw err;
      optionalFailures.push(err);
    }
    addDone(totals[i]!);
    report(i, 0);
  }
  return results;
}

/** Chat files plus the tier's voice model, for the space check before Settings downloads a model. */
export function getTierChatAndVoiceAssets(tier: ModelTier, modelId?: string | null): AssetToDownload[] {
  return [...getTierChatAssets(tier, modelId), ...getTierVoiceAssets(tier)];
}

/**
 * Settings' "Download now": chat files and the tier's voice model as one download with one progress
 * bar. Voice is optional (the mic offers to retry later), so its failure is returned, not thrown.
 */
export async function downloadTierChatAndVoice(
  tier: ModelTier,
  modelId: string | null | undefined,
  onProgress?: DownloadProgressCallback,
  options?: { redownload?: boolean },
): Promise<{ voiceFailed: boolean }> {
  await ensureModelsDirectory();
  const chatAssets = getTierChatAssets(tier, modelId).map((asset) =>
    options?.redownload ? { ...asset, replace: true } : asset,
  );
  const voiceAssets = getTierVoiceAssets(tier);
  const failures: unknown[] = [];
  await downloadAssetList([...chatAssets, ...voiceAssets], onProgress, new Set(voiceAssets.map((a) => a.id)), failures);
  if (failures.length > 0) console.warn("[OfflineMate] Settings: voice model download failed", failures[0]);
  return { voiceFailed: failures.length > 0 };
}

/**
 * Downloads only chat-critical files (model + tokenizer + tokenizer config) for a selected model.
 * Useful for pre-downloading non-primary tier variants from Settings.
 */
export async function downloadTierChatModel(
  tier: ModelTier,
  modelId?: string | null,
  onProgress?: DownloadProgressCallback,
) {
  await ensureModelsDirectory();
  const assets = getTierChatAssets(tier, modelId);
  const active = resolveModelForTier(tier, modelId);
  console.log("[OfflineMate] Settings: downloadTierChatModel", {
    tier,
    modelId: active.id,
    assetCount: assets.length,
    assetIds: assets.map((a) => a.id),
  });
  return downloadAssetList(assets, onProgress);
}

/**
 * Downloads the tier's Whisper model. Switching tiers in Settings only fetches chat files, so voice
 * input calls this when the tier's STT model is missing (no-op when already on disk).
 */
export async function downloadTierVoiceModel(
  tier: ModelTier,
  onProgress?: DownloadProgressCallback,
) {
  await ensureModelsDirectory();
  const assets = getTierVoiceAssets(tier);
  console.log("[OfflineMate] Voice: downloadTierVoiceModel", { tier, assetIds: assets.map((a) => a.id) });
  return downloadAssetList(assets, onProgress);
}

/**
 * Fetches the chat files for a model again; each old file stays until its new copy is complete. Repairs a damaged copy (e.g. a truncated file
 * left by builds before 0.7.0, which wrote downloads in place) that still passes the exists check.
 */
export async function redownloadTierChatModel(
  tier: ModelTier,
  modelId?: string | null,
  onProgress?: DownloadProgressCallback,
) {
  await ensureModelsDirectory();
  const assets = getTierChatAssets(tier, modelId).map((asset) => ({ ...asset, replace: true }));
  return downloadAssetList(assets, onProgress);
}

export async function modelExists(modelId: string) {
  const info = await FileSystem.getInfoAsync(getModelPath(modelId));
  return info.exists;
}

