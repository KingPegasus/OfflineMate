# Model Comparison and Tier-Wise Selection

This document is the reference for OfflineMate model options, their pros, and how users select models within each tier. See also [model-and-capability-tiers.md](./model-and-capability-tiers.md) for tier strategy, [tech/models.md](../tech/models.md) for technical details, and [qwen35-compatibility-research.md](../tech/qwen35-compatibility-research.md) for the latest compatibility research (October 2026, `react-native-executorch` 0.11.0).

---

## How Model Selection Works

1. **Onboarding / Settings**: User selects a **tier** (Lite, Standard, or Full) based on device RAM.
2. **Per-tier variant (Settings)**: Every tier has a model picker listing its primary plus alternates. Non-default variants can be downloaded from Settings or on first chat message.
3. **App behavior**: Each tier loads the selected variant, or the primary when none is selected (`tierModelIds[tier] = null`).
4. **Fallback**: If the model fails to load (for example OOM), the app automatically downgrades to the next lower tier and retries.

Implementation plan: [per-tier-model-selection-plan.md](./per-tier-model-selection-plan.md)

---

## Models by Tier

> **0.15.0:** Gemma 4 E2B (text and photo), Llama 3.2 (1B and 3B) and Qwen 3 4B were removed: they crashed or timed out on test devices (see [CRASHES.md](../CRASHES.md)). LFM3 1.7B and LFM3 VL 2B were added. Since 0.14.0 every tier's default reads photos.

### Lite Tier (3–4 GB RAM)

Target: weak devices. Prioritize speed, battery, and minimal RAM. No RAG retrieval; shorter context.

| Model | Size | Download | Pros |
|-------|------|----------|------|
| **LFM 2.5 VL 450M** (primary) | 450M | ~619 MB | Reads photos; fast |
| **SmolLM2 135M** (alternate) | 135M | ~534 MB | Smallest, fastest; lowest RAM use; ideal for low-end phones |
| **SmolLM2 360M** (alternate) | 360M | ~1.3 GB | Better chat quality than 135M; still fast and efficient |
| **LFM 2.5 350M** (alternate) | 350M | ~432 MB | Liquid hybrid architecture; fast first token; stronger instruction following |

**Available but not in the app registry:**

- **Qwen 3 0.6B**: better reasoning than SmolLM at a similar size (~400 MB).
- **Hammer 2.1 0.5B**: tuned for assistant/tool workflows.
- **Qwen 3.5 0.8B**: exported, but the 8da4w file is **~1.4 GB**, too large for this tier.

---

### Standard Tier (6–8 GB RAM)

Target: mid-range devices. Full RAG, tools, and speech. Balanced quality and responsiveness.

| Model | Size | Download | Pros |
|-------|------|----------|------|
| **LFM 2.5 VL 1.6B** (primary) | 1.6B | ~2.3 GB | Reads photos; fast on 8 GB phones |
| **LFM3 VL 2B** (alternate) | 2B | ~1.9 GB | Reads photos; newer LFM3 line; 25–39 tok/s on a Samsung S23 |
| **LFM3 1.7B** (alternate) | 1.7B | ~1.2 GB | Text only; 27–40 tok/s on a Samsung S23; thinks before answering |
| **Qwen 3 1.7B** (alternate) | 1.7B | ~1.2 GB | Strong chat and tool use |
| **Qwen 3.5 2B** (alternate) | 2B | ~2.9 GB | Newer Qwen line; experimental slow prefill |
| **MiniCPM5 2B** (alternate) | 2B | ~1.3 GB | New in RNE 0.11.0; vendor claims strong coding/agent results; 8K context |
| **SmolLM2 1.7B** (alternate) | 1.7B | ~970 MB | Fast; efficient |

**Available but not in the app registry:**

- **LFM 2.5 1.2B**: compact instruction-following model.
- **Hammer 2.1 1.5B**: tuned for function/tool calling (reminders, search, calendar).
- **Bielik v3 1.5B**: Polish/CEE regional model.


---

### Full Tier (10–12+ GB RAM)

Target: strong devices. Longer context (8K), advanced planner, richer RAG.

| Model | Size | Download | Pros |
|-------|------|----------|------|
| **LFM 2.5 VL 1.6B** (primary) | 1.6B | ~2.3 GB | Same as Balanced's default, so 8 GB phones can use Smartest's features |
| **LFM3 VL 2B** (alternate) | 2B | ~1.9 GB | Reads photos |
| **LFM 2.5 2.6B** (alternate) | 2.6B | ~1.7 GB | Hybrid architecture for fast decode; thinks before answering |

**Available but not in the app registry:**

- **Phi 4 Mini 3.8B**: Microsoft reasoning model.
- **Hammer 2.1 3B**: tool-calling focused.

**Removed in 0.15.0:** Qwen 3 4B (timed out on the 12 GB emulator) and Llama 3.2 3B (closed by Android on an 8 GB phone).

---

## Quick Comparison Matrix

| Tier | Primary | Alternates (in app) | Best for… |
|------|---------|---------------------|-----------|
| Lite | LFM 2.5 VL 450M | SmolLM2 135M, SmolLM2 360M, LFM 2.5 350M | Low RAM; speed; basic chat |
| Standard | LFM 2.5 VL 1.6B | LFM3 VL 2B, LFM3 1.7B, Qwen 3 1.7B, Qwen 3.5 2B, MiniCPM5 2B, SmolLM2 1.7B | General chat; tools; RAG |
| Full | LFM 2.5 VL 1.6B | LFM3 VL 2B, LFM 2.5 2.6B | Complex reasoning; long context |

---

## Model Families Summary

| Family | Vendor | Strengths / status |
|--------|--------|--------------------|
| **Gemma 4** | Google | Removed in 0.15.0: crashed with RNE 0.11.1's native libraries |
| **Qwen 3** | Alibaba | General chat; tool use; multilingual |
| **Qwen 3.5** | Alibaba | 2B in app; legacy-only exports; slow prefill; 0.8B too large for Lite; 4B not exported |
| **MiniCPM5** | OpenBMB | 2B in app (new in RNE 0.11.0) |
| **LFM 2.5** | Liquid AI | 350M and 2.6B in app; 1.2B and VL variants available |
| **LFM3** | Liquid AI | 1.7B and VL 2B in app since 0.15.0 (ExecuTorch v0.11.1 exports) |
| **SmolLM2** | Hugging Face | Speed; efficiency; small size |
| **Llama 3.2** | Meta | Removed in 0.15.0: crashed without AVX; 3B closed by Android on 8 GB |
| **Hammer 2.1** | MadeAgents | Function/tool calling |
| **Phi 4 Mini** | Microsoft | Reasoning; complex tasks |
| **Bielik v3** | SpeakLeash | Polish/CEE regional |

### Not Practical for Phone Tiers

None of these ship phone-tier ExecuTorch exports:

- **Qwen 3.6 / 3.7 / 3.8**: 27B+ dense, large MoE, or API-only.
- **Moonshot Kimi K2.x**: 1T MoE; cloud/API only.
- **DeepSeek V3/V4**: 671B+ MoE. R1 distills have no turnkey RN exports.
- **MiniMax M2/M2.7**: 230B+ MoE.
- **Zhipu GLM-4-9B**: no ExecuTorch export path.
- **Mistral Small 3 (24B)**: too large for phone RAM.

---

## Where to Change Model Selection

- **Code**: `src/ai/model-registry.ts`: tier specs, primary/alternates.
- **Settings UI**: `app/(tabs)/settings.tsx`: tier picker plus per-tier model variant picker.
- **Persisted choice**: `src/stores/settings-store.ts`: `tierModelIds` (per-tier selected model id, `null` = primary).
- **Onboarding**: `app/onboarding.tsx`: tier picker and primary model download.
- **LLM loading**: `src/ai/llm-engine.ts`: `initialize(tier, { modelId })` via `resolveModelForTier`.
- **Model downloads**: `src/ai/model-manager.ts`: onboarding downloads the tier primary; alternates are fetched from Settings or on first chat load.

---

## References

- [Model and capability tiers](./model-and-capability-tiers.md)
- [Tech: models](../tech/models.md)
- [On-device model compatibility research](../tech/qwen35-compatibility-research.md)
- [React Native ExecuTorch docs](https://docs.swmansion.com/react-native-executorch/docs)
- [React Native ExecuTorch benchmarks](https://docs.swmansion.com/react-native-executorch/docs/benchmarks)
- [Software Mansion Hugging Face models](https://huggingface.co/software-mansion)
