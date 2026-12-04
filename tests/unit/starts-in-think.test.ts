import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { LLMEngine } from "@/ai/llm-engine";
import { resolveModelForTier } from "@/ai/model-registry";
import { parseThinkTaggedContent } from "@/ai/think-parser";

// Found testing 0.15.0 on the 10 GB emulator: LFM 2.5 2.6B's chat template ends with "<think>", so its
// text began inside the thinking and only "</think>" arrived. Chat showed the steps as the answer.
function engineWith(text: string, startsInThink: boolean) {
  const engine = new LLMEngine();
  const module = {
    generate: vi.fn(async () => {
      const cb = (engine as unknown as { streamCallback: ((t: string) => void) | null }).streamCallback;
      cb?.(text.slice(0, 10));
      cb?.(text.slice(10));
      return text;
    }),
    interrupt: vi.fn(),
    delete: vi.fn(),
  };
  Object.assign(engine as unknown as Record<string, unknown>, {
    llm: module,
    isLoaded: true,
    loadedStartsInThink: startsInThink,
  });
  return engine;
}

const RAW = "The user wants the capital. It is Paris.</think>The capital of France is Paris.";
const ASK = [{ id: "1", role: "user" as const, content: "Capital of France?", createdAt: 0 }];

describe("models whose template starts the thinking", () => {
  it("LFM 2.5 2.6B and LFM3 are marked, and the other models aren't", () => {
    expect(resolveModelForTier("full", "lfm2.5-2.6b").startsInThink).toBe(true);
    expect(resolveModelForTier("standard", "lfm3-1.7b").startsInThink).toBe(true);
    expect(resolveModelForTier("standard", "lfm3-vl-2b").startsInThink).toBe(true);
    expect(resolveModelForTier("standard", null).startsInThink).toBeFalsy();
    expect(resolveModelForTier("standard", "qwen3-1.7b").startsInThink).toBeFalsy();
    expect(resolveModelForTier("full", null).startsInThink).toBeFalsy();
  });

  it("the engine adds the opening tag to the streamed and finished text", async () => {
    const engine = engineWith(RAW, true);
    let streamed = "";
    const full = await engine.generate(ASK, (t) => {
      streamed += t;
    });
    expect(streamed).toBe(`<think>${RAW}`);
    expect(full).toBe(`<think>${RAW}`);
    const parsed = parseThinkTaggedContent(full);
    expect(parsed.response).toBe("The capital of France is Paris.");
    expect(parsed.thinking).toContain("The user wants the capital");
  });

  it("other models' text is left as it is", async () => {
    const engine = engineWith("Paris.", false);
    expect(await engine.generate(ASK)).toBe("Paris.");
  });
});

// Found the same day: after a Smartest reply the app switched to Balanced by itself, because a check
// from March compared the app's own memory use (over 1.2 GB with any Smartest model) with 1.2 GB.
// It went unnoticed while Smartest and Balanced had the same default model.
describe("Smartest stays selected", () => {
  it("Chat doesn't drop to Balanced after loading Smartest", () => {
    const chat = readFileSync("src/hooks/useLLMChat.ts", "utf8");
    expect(chat).not.toMatch(/isMemoryPressureHigh/);
    expect(chat).not.toMatch(/activeTier = "standard";\s*setTier\("standard"\)/);
  });
});

// Found the same day: LFM 2.5 2.6B takes at most 128 tokens per call, but the runner only split longer
// prompts for MLX models, so the third question (or any long one) failed with "Failed to generate text".
describe("long prompts on models with a small input", () => {
  it("the react-native-executorch patch prefills in chunks of the model's input size", () => {
    const patch = readFileSync("patches/react-native-executorch+0.11.1.patch", "utf8");
    expect(patch).toContain("legacy/cpp/runner/text_runner.cpp");
    expect(patch).toMatch(/\+\s+\(tokens_per_call > 1 && tokens_per_call < config_\.max_seq_len\)/);
  });

  // Found the same week: LFM3 VL 2B takes at most 256 tokens per call, and a photo with its question (302 tokens)
  // failed with "Failed to generate multimodal response". The photo runner now splits both steps too.
  it("the patch also splits a photo's message into pieces of the model's input size", () => {
    const patch = readFileSync("patches/react-native-executorch+0.11.1.patch", "utf8");
    expect(patch).toContain("legacy/cpp/runner/multimodal_prefiller.cpp");
    expect(patch).toContain("+    const int64_t embed_cap = tokens_per_call(kTokenEmbeddingMethod, 1);");
    expect(patch).toContain("+    const int64_t decoder_cap = tokens_per_call(kTextModelMethod, 1);");
  });
});
