# Model Strategy Technical Notes

This document tracks model families, target tiers, and migration strategy. For user-facing model options and pros per tier, see [architecture/model-comparison-and-selection.md](../architecture/model-comparison-and-selection.md).

## Goals

- Cover weak and strong devices
- Keep inference local
- Preserve option to switch model family without architecture rewrite

## Model Families in Scope

- Qwen 3 family (0.6B, 1.7B, 4B as available in runtime ecosystem)
- Qwen 2.5 family (0.5B, 1.5B, 3B as conservative built-in alternates)
- SmolLM2 family (135M, 360M, 1.7B)
- Llama 3.2 family (removed in 0.15.0)
- Hammer 2.1 family (0.5B, 1.5B, 3B tool-calling candidates)
- LFM 2.5 (350M, 1.2B, VL variants)
- Phi 4 Mini 4B (Full-tier reasoning candidate)
- Qwen 3.5 (0.8B, 2B; legacy-only exports with experimental prefill)
- Gemma 4 E2B and E2B multimodal (removed in 0.15.0)
- LFM3 1.7B and LFM3 VL 2B (added in 0.15.0)
- MiniCPM5 2B (new in react-native-executorch 0.11.0)
- LFM 2.5 2.6B (new in react-native-executorch 0.11.0)
- Bielik v3.0 1.5B (Polish/CEE locale)

## Tier-Driven Model Assignment

- Lite tier:
  - LFM 2.5 VL 450M (primary)
  - Settings alternates: SmolLM2 135M, SmolLM2 360M, LFM 2.5 350M
- Standard tier:
  - LFM 2.5 VL 1.6B (primary)
  - Settings alternates: LFM3 VL 2B, LFM3 1.7B, Qwen 3 1.7B, Qwen 3.5 2B, MiniCPM5 2B, SmolLM2 1.7B
- Full tier:
  - LFM 2.5 VL 1.6B (primary)
  - Settings alternates: LFM3 VL 2B, LFM 2.5 2.6B

## Quantization and Performance

- Use runtime-supported quantized variants where available
- Tune by:
  - max generated tokens
  - prompt length budget
  - temperature/top-p bounds
  - tool-routing strategy per tier

## Response Quality Guards (Loop/Repeat Protection)

Small on-device models can get stuck in local loops (sentence repetition) when temperature/sampling
are not constrained enough, or when prompt context is noisy. To reduce that:

- Runtime generation is configured per tier using `temperature` + `top-p`:
  - Lite: lower randomness for stability
  - Standard/Full: slightly higher creativity while staying bounded
- Token streaming path includes a repetition detector that interrupts generation when repeated sentence
  patterns are detected several times in the recent output window.
- A final output cleanup guard removes excessive duplicate lines/sentence tails before the response is
  persisted and spoken.

These guards are intentionally lightweight and deterministic to avoid heavy post-processing overhead on
low-end devices.

## Fallback and Recovery

- If model fails to load:
  - downgrade one tier
  - present user-visible notice
  - keep app interactive with reduced capability

## Qwen 3.5 Path

- Qwen 3.5 **0.8B and 2B** pre-exports exist only in the deprecated `react-native-executorch/legacy` registry (`QWEN3_5_*_QUANTIZED`). They are not in the new 0.11 `models` registry.
- Support is **experimental**: Gated DeltaNet causes slow prefill. Benchmark before enabling `QWEN35_MIGRATION_FLAG`.
- The 0.8B 8da4w export is **~1.4 GB**, too large for Lite.
- **Qwen 3.5 4B** is still not exported. Qwen 3 4B was removed in 0.15.0.
- **Detailed research:** See [qwen35-compatibility-research.md](./qwen35-compatibility-research.md)

## 2026 Compatibility Watchlist (October recheck)

- **react-native-executorch v0.11.0:** installed. OfflineMate still uses the deprecated `legacy` entry point. MiniCPM5 2B and LFM 2.5 2.6B are new-API-only, so the registry references their v0.11.0 asset URLs directly. Migrating to the new API unlocks 16K-context re-exports, constrained decoding, and `enable_thinking`.
- **Gemma 4:** removed in 0.15.0 (crashed with RNE 0.11.1's native libraries).
- **Qwen 3.5:** 2B wired as Standard alternate; 0.8B too large for Lite; 4B/9B still missing; Qwen 3.6–3.8 have no phone-class sizes.
- **LFM3:** 1.7B and VL 2B ExecuTorch exports (v0.11.1) are in the app since 0.15.0. The photo model needs the multimodal prefill patch in `patches/react-native-executorch+0.11.1.patch`.
- **Kimi K2.x / DeepSeek V3/V4 / MiniMax M2 / GLM-4-9B / Mistral Small 3:** not practical for phone tiers (see research doc).
- **Built-in options not yet wired:** Qwen 3 0.6B, LFM 2.5 1.2B, Hammer 2.1, Phi 4 Mini, Bielik v3.0.

## ExecuTorch Deployment (Best Practices)

- **Export:** Models are exported to `.pte` (ExecuTorch) format; Hugging Face Optimum and native export paths are supported. The runtime loads these files from app storage (e.g. after download from model manager).
- **Quantization:** 4-bit post-training quantization (e.g. GPTQ) is common for mobile; it enables larger models (e.g. 7B-class) on flagship devices. Our tiers use smaller, quantized variants (e.g. 0.6B–4B) for broader device coverage.
- **Delegation:** Use backend delegation where available—XNNPack (CPU), Core ML (iOS), MPS (Apple Silicon), Qualcomm AI Stack (Android NPU)—to improve latency and energy use.
- **Why on-device:** Keeps data local (privacy), avoids network latency, enables offline use, and removes per-request cloud cost. Trade-off: mobile inference is memory- and battery-bound; tier selection and generation guards help stay within device limits.

## On-Device Constraints (Memory, Battery)

- **Memory:** LLM inference is largely memory-bound. Small models (sub‑billion parameters) and quantization reduce RAM pressure; tier fallbacks prevent OOM on low-end devices.
- **Battery and thermal:** Continuous inference can impact battery and thermal behavior. Interrupt and timeout logic, plus optional background unload, help avoid sustained heavy load.
- **Accuracy vs. size:** Sub-billion and low-billion models (e.g. MobileLLM, Phi-3-mini) can match or approach larger models when optimized for edge; we rely on tiered model assignment and generation config (temperature, top-p) to balance quality and stability.

## References

- [Qwen (Alibaba)](https://github.com/QwenLM)
- [React Native ExecuTorch](https://docs.swmansion.com/react-native-executorch/docs)
- [React Native ExecuTorch available LLM models](https://mintlify.com/software-mansion/react-native-executorch/llm/available-models)
- [ExecuTorch LLM Deployment](https://docs.pytorch.org/executorch/stable/llm/getting-started.html)
- [ExecuTorch (executorch.ai)](https://executorch.ai/)
- [LLMModule / GenerationConfig](https://docs.swmansion.com/react-native-executorch/docs/typescript-api/natural-language-processing/LLMModule)
- [ExecuTorch repository](https://github.com/pytorch/executorch)
- [Llama (Meta)](https://huggingface.co/meta-llama)
- [SmolLM (HuggingFace)](https://huggingface.co/HuggingFaceTB)
- [MobileLLM (arxiv)](https://arxiv.org/abs/2402.14905)
