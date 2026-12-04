import {
  getModelsForTier,
  resolveModelForTier,
} from "@/ai/model-registry";

describe("model registry", () => {
  it("lists standard primary and alternates including Qwen 3.5 2B", () => {
    const models = getModelsForTier("standard");
    const ids = models.map((m) => m.id);
    expect(ids).toContain("qwen3-1.7b");
    expect(ids).toContain("qwen3.5-2b");
  });

  // Removed in 0.15.0: Gemma crashed with the new native libraries, Llama 3.2 on x86_64 without AVX.
  it("offers no Gemma or Llama model", () => {
    for (const tier of ["lite", "standard", "full"] as const) {
      expect(getModelsForTier(tier).map((m) => m.id).join(" ")).not.toMatch(/gemma|llama/);
    }
    expect(resolveModelForTier("standard", "gemma4-e2b").id).toBe("lfm2.5-vl-1.6b");
    expect(resolveModelForTier("full", "llama3.2-3b").id).toBe("lfm2.5-vl-1.6b");
  });

  it("resolveModelForTier uses primary when modelId is null", () => {
    const spec = resolveModelForTier("standard", null);
    expect(spec.id).toBe("lfm2.5-vl-1.6b");
  });

  it("resolveModelForTier resolves known alternates", () => {
    expect(resolveModelForTier("standard", "qwen3.5-2b").family).toBe("Qwen 3.5");
  });

  it("lists react-native-executorch 0.11 additions per tier", () => {
    expect(getModelsForTier("lite").map((m) => m.id)).toContain("lfm2.5-350m");
    expect(getModelsForTier("standard").map((m) => m.id)).toContain("minicpm5-2b");
    expect(getModelsForTier("full").map((m) => m.id)).toContain("lfm2.5-2.6b");
  });

  it("points MiniCPM5 and LFM 2.5 2.6B at v0.11.0 assets", () => {
    for (const [tier, id] of [
      ["standard", "minicpm5-2b"],
      ["full", "lfm2.5-2.6b"],
    ] as const) {
      const { runtime } = resolveModelForTier(tier, id);
      expect(runtime.modelSource).toMatch(/\/resolve\/v0\.11\.0\/.+_xnnpack_8da4w\.pte$/);
      expect(runtime.tokenizerSource).toMatch(/\/resolve\/v0\.11\.0\/.*tokenizer\.json$/);
      expect(runtime.tokenizerConfigSource).toMatch(/\/resolve\/v0\.11\.0\/.*tokenizer_config\.json$/);
    }
  });

  it("resolveModelForTier falls back to primary for unknown ids", () => {
    expect(resolveModelForTier("standard", "not-a-model").id).toBe("lfm2.5-vl-1.6b");
  });
});
