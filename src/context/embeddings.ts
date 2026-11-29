import { assertAiModelsSupported } from "@/ai/ai-support";
import { deleteExecutorchCopy, trackExecutorchDownload } from "@/ai/executorch-download";
import { getLocalEmbeddingSources } from "@/ai/model-manager";
import { ALL_MINILM_L6_V2, TextEmbeddingsModule } from "react-native-executorch/legacy";

const EMBEDDING_DIMENSIONS = 384;
const MAX_CACHE_ENTRIES = 256;

type EmbeddingMode = "native" | "fallback";

let embeddingsModule: TextEmbeddingsModule | null = null;
let loadPromise: Promise<void> | null = null;
const embeddingCache = new Map<string, { vector: number[]; mode: EmbeddingMode }>();
let fallbackCallsSinceReset = 0;
let nativeCallsSinceReset = 0;
let lastEmbeddingMode: EmbeddingMode = "native";

function normalizeInput(text: string) {
  return text.replace(/\s+/g, " ").trim().slice(0, 1024);
}

function cacheSet(key: string, value: number[], mode: EmbeddingMode) {
  if (embeddingCache.has(key)) {
    embeddingCache.delete(key);
  }
  embeddingCache.set(key, { vector: value, mode });
  if (embeddingCache.size > MAX_CACHE_ENTRIES) {
    const oldest = embeddingCache.keys().next().value as string | undefined;
    if (oldest) embeddingCache.delete(oldest);
  }
}

function recordEmbeddingMode(mode: EmbeddingMode) {
  lastEmbeddingMode = mode;
  if (mode === "fallback") {
    fallbackCallsSinceReset += 1;
  } else {
    nativeCallsSinceReset += 1;
  }
}

function fallbackEmbedding(text: string): number[] {
  // Deterministic fallback keeps retrieval operational if the runtime model cannot load.
  const seed = Array.from(text).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 1000003, 7);
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => ((seed + i * 17) % 1000) / 1000);
}

const EMBEDDING_DOWNLOAD_BYTES = 91 * 1024 * 1024;

async function ensureEmbeddingsModule() {
  if (embeddingsModule) return embeddingsModule;
  // Without setup's files, ExecuTorch would download the model (91 MB) before failing to load it.
  assertAiModelsSupported();
  if (!loadPromise) {
    loadPromise = (async () => {
      const local = await getLocalEmbeddingSources().catch(() => null);
      // Only shows when ExecuTorch really downloads the model (setup was skipped and it has no copy).
      const download = trackExecutorchDownload("notes", ALL_MINILM_L6_V2.modelSource, EMBEDDING_DOWNLOAD_BYTES, "Notes search");
      try {
        embeddingsModule = await TextEmbeddingsModule.fromModelName(
          local ? { ...ALL_MINILM_L6_V2, ...local } : ALL_MINILM_L6_V2,
          download.onProgress,
        );
      } finally {
        download.end();
      }
      // Earlier versions made ExecuTorch download its own copy (91 MB). Setup's files just loaded, so it's not needed.
      if (local && typeof ALL_MINILM_L6_V2.modelSource === "string") {
        await deleteExecutorchCopy(ALL_MINILM_L6_V2.modelSource);
      }
    })();
  }
  await loadPromise;
  return embeddingsModule;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const normalized = normalizeInput(text);
  if (!normalized) {
    recordEmbeddingMode("native");
    return Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);
  }
  const cached = embeddingCache.get(normalized);
  if (cached) {
    recordEmbeddingMode(cached.mode);
    return cached.vector;
  }

  try {
    const module = await ensureEmbeddingsModule();
    if (!module) throw new Error("Embeddings module failed to initialize.");
    const embedding = Array.from(await module.forward(normalized));
    cacheSet(normalized, embedding, "native");
    recordEmbeddingMode("native");
    return embedding;
  } catch {
    const fallback = fallbackEmbedding(normalized);
    cacheSet(normalized, fallback, "fallback");
    recordEmbeddingMode("fallback");
    return fallback;
  }
}

export function toSqlVector(embedding: number[]) {
  return `[${embedding.map((value) => Number(value.toFixed(6))).join(",")}]`;
}

export function resetEmbeddingHealthWindow() {
  fallbackCallsSinceReset = 0;
  nativeCallsSinceReset = 0;
}

export function getEmbeddingHealthWindow() {
  return {
    lastEmbeddingMode,
    fallbackCallsSinceReset,
    nativeCallsSinceReset,
  };
}

