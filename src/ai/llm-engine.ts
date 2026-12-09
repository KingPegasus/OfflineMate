import { assertAiModelsSupported } from "@/ai/ai-support";
import { resolvePrimaryRuntimeForLoad } from "@/ai/model-manager";
import { resolveModelForTier, type ModelSpec } from "@/ai/model-registry";
import { parseToolActionDecision } from "@/ai/tool-action-schema";
import type { ChatMessage, ModelTier } from "@/types/assistant";
import { LLMModule } from "react-native-executorch/legacy";
import type { LLMModelName, Message } from "react-native-executorch/legacy";

export type LLMInitializeOptions = {
  /** When set, loads this registry model instead of the tier primary. */
  modelId?: string | null;
  /** When true, bypasses onboarding local files and uses runtime model URLs/paths directly. */
  forceRuntimeSources?: boolean;
  /** ExecuTorch reports progress while fetching the model binary from a remote URL (0–1). */
  onDownloadProgress?: (progress: number) => void;
};

// The runtime API in react-native-executorch evolves quickly. This adapter keeps
// app code stable and allows swapping runtime implementations later.
type LLMGenerationConfig = {
  temperature?: number;
  topp?: number;
  minP?: number;
  repetitionPenalty?: number;
  outputTokenBatchSize?: number;
  batchTimeInterval?: number;
};

function getGenerationConfigForTier(tier: ModelTier): LLMGenerationConfig {
  if (tier === "lite") {
    return {
      // Lower randomness helps tiny models avoid drift and repetition loops.
      temperature: 0.25,
      topp: 0.8,
      outputTokenBatchSize: 8,
      batchTimeInterval: 35,
    };
  }
  if (tier === "standard") {
    return {
      temperature: 0.35,
      topp: 0.85,
      outputTokenBatchSize: 10,
      batchTimeInterval: 30,
    };
  }
  return {
    temperature: 0.45,
    topp: 0.9,
    outputTokenBatchSize: 12,
    batchTimeInterval: 25,
  };
}

/** Tier defaults with the model card's recommended sampling (e.g. LFM2.5-VL) layered on top. */
function getGenerationConfig(tier: ModelTier, spec: ModelSpec): LLMGenerationConfig {
  return { ...getGenerationConfigForTier(tier), ...spec.generationOverrides };
}

/**
 * How many later questions still get the photo, so "and the cappuccino?" right after a menu photo
 * works. After that the photo is dropped: re-encoding it costs hundreds of visual tokens and most of
 * the reply time on every turn, and unrelated questions would drift toward it.
 */
export const IMAGE_FOLLOW_UP_TURNS = 1;

/**
 * The native runner only sees an image when the message carries `mediaPath`. Only the newest image
 * is sent, and only on its own turn and the next IMAGE_FOLLOW_UP_TURNS questions.
 */
/** Index of the message whose photo goes to the model this turn, or -1 when no photo is sent. */
function imageMessageIndex(messages: ChatMessage[]): number {
  let index = -1;
  const userIndexes = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  for (const i of userIndexes.slice(-(IMAGE_FOLLOW_UP_TURNS + 1))) if (messages[i]!.imageUri) index = i;
  return index;
}

/** True when this turn sends a photo to the model (its own question, or the follow-up right after). */
export function turnSendsImage(messages: ChatMessage[]): boolean {
  return imageMessageIndex(messages) !== -1;
}

export function toRuntimeMessages(messages: ChatMessage[], includeImages: boolean): Message[] {
  const lastImageIndex = includeImages ? imageMessageIndex(messages) : -1;
  return messages.map((m, i) =>
    i === lastImageIndex
      ? { role: m.role, content: m.content, mediaPath: m.imageUri }
      : { role: m.role, content: m.content },
  );
}

/** Longer than the lines and dots used in normal replies ("-----", "....."). */
const REPEATED_RUN_CHARS = 120;
const MAX_REPEATED_UNIT = 8;

/** True when the text ends in one short piece repeated over and over, such as "****…" or "ababab…". */
function endsInRepeatedRun(text: string): boolean {
  const tail = text.slice(-REPEATED_RUN_CHARS);
  if (tail.length < REPEATED_RUN_CHARS) return false;
  for (let unit = 1; unit <= MAX_REPEATED_UNIT; unit += 1) {
    if (tail.slice(unit) === tail.slice(0, -unit)) return true;
  }
  return false;
}

export function shouldInterruptForRepetition(text: string): boolean {
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized || normalized.length < 120) {
    return false;
  }

  // The checks below compare words and sentences, so they miss a loop without spaces. LFM 2.5 350M wrote
  // only "*" for over 4 minutes (found testing 0.15.0).
  if (endsInRepeatedRun(normalized)) return true;

  // Detect repeated sentence blocks such as "I was trying... I was trying...".
  const sentences = normalized
    .split(/[.!?]\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);
  const tail = sentences.slice(-8);
  if (tail.length >= 4) {
    const counts = new Map<string, number>();
    for (const sentence of tail) {
      const next = (counts.get(sentence) ?? 0) + 1;
      counts.set(sentence, next);
      if (next >= 3) {
        return true;
      }
    }
  }

  // Detect repeated ngram patterns in the recent tail.
  const recent = normalized.slice(-420);
  const words = recent.split(" ").filter(Boolean);
  if (words.length < 24) {
    return false;
  }
  for (let n = 6; n >= 4; n -= 1) {
    const chunk = words.slice(words.length - n).join(" ");
    if (chunk.length < 20) continue;
    let repeats = 0;
    let idx = recent.indexOf(chunk);
    while (idx !== -1) {
      repeats += 1;
      idx = recent.indexOf(chunk, idx + chunk.length);
      if (repeats >= 4) {
        return true;
      }
    }
  }
  return false;
}

export class LLMEngine {
  private static readonly POST_INTERRUPT_COOLDOWN_MS = 450;
  /**
   * Retries when the native runner still says it's generating (code 104). Its promise can settle a
   * moment before it is free again, and on a slow phone that moment outlasted the old ~2 s of retries
   * ("The model is currently generating…" seen testing 0.14.0). About 16 s in all.
   */
  private static readonly GENERATE_BUSY_RETRY_DELAYS_MS = [150, 300, 600, 1000, 1500, 2500, 4000, 6000];
  private initializedTier: ModelTier | null = null;
  private initializedModelId: string | null = null;
  /** Text-only models would fail on an image, so images are sent only when the loaded model has vision. */
  private loadedSupportsVision = false;
  /** See `ModelSpec.startsInThink`. */
  private loadedStartsInThink = false;
  private llm: LLMModule | null = null;
  private isLoaded = false;
  /** True while `load()` is in progress; native interrupt can cancel in-flight fetch/download before `isLoaded`. */
  private loadInFlight = false;
  /** Bumped on each new load attempt or cancel; stale loads must not configure after await. */
  private loadGeneration = 0;
  /**
   * Receives the running reply's text. Each run sets it just before its native call, once the previous
   * run has ended, and clears only its own. Set any earlier, the previous run's cleanup cleared it, so
   * the new reply showed no text as it was written, and the old reply's last text could end up in it.
   */
  private streamCallback: ((token: string) => void) | null = null;
  /** Timestamp of the last interrupt call; used to avoid immediate post-interrupt re-generate races. */
  private lastInterruptAtMs = 0;
  /**
   * The native generate call in progress. interrupt() only asks it to stop, so the model must not be
   * freed until this settles: deleting it mid-generate crashed in Module::~Module (Play crash on a
   * Kyocera URBANO V04, 0.12.0, from a Settings tap while a reply was still being written).
   */
  private generationInFlight: Promise<unknown> | null = null;
  /** A model waiting to be freed once its generation returns; initialize() waits for it. */
  private pendingDispose: Promise<void> | null = null;
  /** When the last native generate returned (ms), for the settle wait in unload(). */
  private lastGenerationSettledAt = 0;
  /**
   * How long after a generate returns before the model may be freed. The native runner can still be
   * finishing for a moment after the JS promise settles (testing 0.14.0 saw "The model is currently
   * generating" right after a reply). The same Module::~Module crash as the Kyocera one came in from a
   * Samsung Galaxy A50 (Android 11, 0.12.0), from a tap that unloaded the model.
   */
  static readonly DISPOSE_SETTLE_MS = 1500;
  private runEndedEarly: "stopped" | "repeating" | null = null;

  /**
   * Why the latest native run was told to end early, or null if it wasn't. The model returns its text
   * normally either way.
   * - `stopped`: interrupt() or unload() (Stop, switching models or leaving the app).
   * - `repeating`: it kept repeating itself. This often ends mid-sentence, so Chat says why.
   */
  get lastRunEndedEarly(): "stopped" | "repeating" | null {
    return this.runEndedEarly;
  }

  /** Runs the native generate and records it, so unload() can wait for it before freeing the model. */
  private runNativeGenerate(llm: LLMModule, mapped: Message[]): Promise<string> {
    this.runEndedEarly = null;
    const run = llm.generate(mapped);
    this.generationInFlight = run;
    const clear = () => {
      this.lastGenerationSettledAt = Date.now();
      if (this.generationInFlight === run) this.generationInFlight = null;
    };
    run.then(clear, clear);
    return run;
  }

  /** Waits until no generate is running and the last one returned at least DISPOSE_SETTLE_MS ago. */
  private async waitUntilSettled(running: Promise<unknown> | null): Promise<void> {
    if (running) await running.then(() => undefined, () => undefined);
    const left = LLMEngine.DISPOSE_SETTLE_MS - (Date.now() - this.lastGenerationSettledAt);
    if (left > 0) await (this.backgroundSafeDelay?.(left) ?? this.sleep(left));
  }

  /**
   * A wait for unload() that also runs while the app is in the background (Android: the download
   * service's native delay). React Native stops setTimeout then, so an unload on leaving the app right
   * after a reply would otherwise wait until the app came back. Returns null to fall back to setTimeout.
   */
  private backgroundSafeDelay: ((ms: number) => Promise<void> | null) | null = null;

  setBackgroundSafeDelay(delay: ((ms: number) => Promise<void> | null) | null) {
    this.backgroundSafeDelay = delay;
  }

  /**
   * A run whose caller gave up (a planning or search step timed out) keeps going natively, and the
   * next request then failed with "The model is currently generating" (code 104; seen testing 0.14.0
   * on the emulator). Stop it and wait for it to end before starting another.
   *
   * Call it as `while (this.generationInFlight && !signal?.aborted) await ...`, with no `await` between that check and the
   * native call. When several requests are waiting, the first one to start makes the others wait again.
   * With the check in here, two could pass it and start together. A cancelled request must not call this:
   * the reply it would stop could be the user's next one.
   */
  private async stopPreviousGeneration(): Promise<void> {
    const running = this.generationInFlight;
    if (!running) return;
    this.interrupt();
    await running.then(
      () => undefined,
      () => undefined,
    );
  }

  private deleteModule(m: LLMModule) {
    try {
      m.delete();
    } catch (e) {
      console.warn("[OfflineMate] LLM unload failed (model may still be in use):", e);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async waitForPostInterruptCooldown(): Promise<void> {
    if (this.lastInterruptAtMs <= 0) return;
    const elapsed = Date.now() - this.lastInterruptAtMs;
    const remaining = LLMEngine.POST_INTERRUPT_COOLDOWN_MS - elapsed;
    if (remaining > 0) {
      await this.sleep(remaining);
    }
  }

  private isModelBusyError(error: unknown): boolean {
    const code = (error as { code?: number })?.code;
    const message = error instanceof Error ? error.message : String(error ?? "");
    return code === 104 || /currently generating/i.test(message);
  }

  /**
   * Call when init times out or user switches tier mid-load. Stops overlapping native downloads
   * (ExecuTorch error 181 "Already downloading this file") when fallback init runs immediately after.
   */
  cancelPendingLoad() {
    this.loadGeneration += 1;
    this.interrupt();
    this.unload();
    /** Cancel ends any in-flight load; stale `initialize` finally must not leave this stuck true. */
    this.loadInFlight = false;
  }

  /**
   * Tear down a specific `LLMModule` from a superseded init without touching the singleton when
   * a newer `initialize()` already replaced `this.llm` (timeout → fallback race).
   */
  private disposeOrphanInitModule(m: LLMModule) {
    try {
      if (typeof (m as { interrupt?: () => void }).interrupt === "function") {
        try {
          (m as { interrupt: () => void }).interrupt();
        } catch (e) {
          const code = (e as { code?: number })?.code;
          const msg = e instanceof Error ? e.message : String(e);
          if (code !== 102 && !/not loaded/i.test(msg)) {
            console.warn("[OfflineMate] LLM interrupt failed (orphan init):", e);
          }
        }
      }
      m.delete();
    } catch (e) {
      console.warn("[OfflineMate] LLM orphan init dispose failed:", e);
    }
    if (this.llm === m) {
      this.llm = null;
      this.isLoaded = false;
      this.initializedTier = null;
      this.initializedModelId = null;
    }
  }

  async initialize(tier: ModelTier, options?: LLMInitializeOptions) {
    assertAiModelsSupported();
    const spec = resolveModelForTier(tier, options?.modelId);
    if (
      this.llm &&
      this.isLoaded &&
      this.initializedTier === tier &&
      this.initializedModelId === spec.id
    ) {
      return spec;
    }

    const myGen = ++this.loadGeneration;

    if (this.llm) {
      this.interrupt();
      this.unload();
    }
    // Free the previous model before loading the next, so two never sit in memory at once.
    if (this.pendingDispose) await this.pendingDispose;
    if (myGen !== this.loadGeneration) throw new Error("Model load cancelled");

    const tokenCallback = (token: string) => this.streamCallback?.(token);

    const onDownloadProgress = options?.onDownloadProgress;
    this.loadInFlight = true;
    try {
      const runtime = await resolvePrimaryRuntimeForLoad(
        tier,
        options?.modelId,
        !options?.forceRuntimeSources,
      );
      // fromModelName (rather than fromCustomModel) so vision models load with their image encoder enabled.
      const moduleForInit = await LLMModule.fromModelName(
        {
          modelName: "custom" as LLMModelName,
          modelSource: runtime.modelSource,
          tokenizerSource: runtime.tokenizerSource,
          tokenizerConfigSource: runtime.tokenizerConfigSource,
          capabilities: spec.capabilities,
          audioConfig: spec.audioConfig,
        },
        onDownloadProgress ?? (() => {}),
        tokenCallback,
      );
      if (myGen !== this.loadGeneration) {
        this.disposeOrphanInitModule(moduleForInit);
        throw new Error("Model load cancelled");
      }
      this.llm = moduleForInit;
      moduleForInit.configure({
        chatConfig: {
          initialMessageHistory: [],
          systemPrompt: "You are OfflineMate, a local private assistant.",
        },
        generationConfig: getGenerationConfig(tier, spec),
      });
      this.isLoaded = true;
      this.initializedTier = tier;
      this.initializedModelId = spec.id;
      this.loadedSupportsVision = spec.capabilities?.includes("vision") ?? false;
      this.loadedStartsInThink = spec.startsInThink === true;
      return spec;
    } catch (error) {
      if (myGen === this.loadGeneration && this.llm) {
        this.unload();
      }
      throw error;
    } finally {
      if (myGen === this.loadGeneration) {
        this.loadInFlight = false;
      }
    }
  }

  /**
   * Generate with a soft token cap. Uses onToken to accumulate output and interrupts
   * when we hit maxNewTokens (approximate) or when we have parseable JSON.
   * If the run is interrupted, returns the accumulated buffer so the caller can parse it.
   */
  async generateWithMaxTokens(
    messages: ChatMessage[],
    maxNewTokens: number,
    onToken?: (token: string) => void,
    /** See `generate`. */
    signal?: { readonly aborted: boolean },
  ): Promise<string> {
    if (!this.llm || !this.isLoaded) {
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      return `OfflineMate fallback response: ${lastUser?.content ?? "hello"}`;
    }
    const mapped = toRuntimeMessages(messages, this.loadedSupportsVision);
    await this.waitForPostInterruptCooldown();
    let retries = 0;
    let buffer = "";
    while (true) {
      const previousBufferLength = buffer.length;
      const charLimit = Math.max(maxNewTokens * 3, 100);
      let interruptedForCap = false;
      const stream = (piece: string) => {
        const token = buffer.length === 0 ? `${this.thinkPrefix()}${piece}` : piece;
        buffer += token;
        onToken?.(token);
        if (interruptedForCap) return;
        // Only strict JSON parse for early-stop; lenient parser is for complete output in agentic-search-flow
        const decision = parseToolActionDecision(buffer);
        if (decision || buffer.length >= charLimit) {
          interruptedForCap = true;
          try {
            this.interrupt();
          } catch (e) {
            console.warn("[OfflineMate] generateWithMaxTokens interrupt failed:", e);
          }
        }
      };
      while (this.generationInFlight && !signal?.aborted) await this.stopPreviousGeneration();
      if (signal?.aborted) throw new Error("Reply cancelled before it started");
      // unload() may run between retries; never call into a freed model.
      const llm = this.llm;
      if (!llm) throw new Error("Model unloaded");
      this.streamCallback = stream;
      try {
        return this.withThinkPrefix(await this.runNativeGenerate(llm, mapped));
      } catch (e) {
        if (buffer.length > previousBufferLength) return buffer;
        if (!signal?.aborted && this.isModelBusyError(e) && retries < LLMEngine.GENERATE_BUSY_RETRY_DELAYS_MS.length) {
          const delayMs = LLMEngine.GENERATE_BUSY_RETRY_DELAYS_MS[retries]!;
          retries += 1;
          console.warn("[OfflineMate] LLM generate busy after interrupt; retrying in", delayMs, "ms");
          this.interrupt();
          await this.sleep(delayMs);
          continue;
        }
        throw e;
      } finally {
        if (this.streamCallback === stream) this.streamCallback = null;
      }
    }
  }

  async generate(
    messages: ChatMessage[],
    onToken?: (token: string) => void,
    /** Aborted when the caller gave up: the reply then doesn't start (one already running needs interrupt()). */
    signal?: { readonly aborted: boolean },
  ): Promise<string> {
    if (!this.llm || !this.isLoaded) {
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      return `OfflineMate fallback response: ${lastUser?.content ?? "hello"}`;
    }

    const mapped = toRuntimeMessages(messages, this.loadedSupportsVision);
    await this.waitForPostInterruptCooldown();
    let retries = 0;
    while (true) {
      let streamText = "";
      let interruptedForLoop = false;
      const stream = (piece: string) => {
        const token = streamText.length === 0 ? `${this.thinkPrefix()}${piece}` : piece;
        streamText += token;
        onToken?.(token);
        if (!interruptedForLoop && shouldInterruptForRepetition(streamText)) {
          interruptedForLoop = true;
          this.runEndedEarly ??= "repeating";
          try {
            this.llm?.interrupt();
          } catch (error) {
            console.warn("[OfflineMate] Failed to interrupt repetitive generation:", error);
          }
        }
      };
      while (this.generationInFlight && !signal?.aborted) await this.stopPreviousGeneration();
      // The caller may have given up while this was waiting; starting now would block their next question.
      if (signal?.aborted) throw new Error("Reply cancelled before it started");
      // unload() may run between retries; never call into a freed model.
      const llm = this.llm;
      if (!llm) throw new Error("Model unloaded");
      this.streamCallback = stream;
      try {
        return this.withThinkPrefix(await this.runNativeGenerate(llm, mapped));
      } catch (error) {
        if (!signal?.aborted && this.isModelBusyError(error) && retries < LLMEngine.GENERATE_BUSY_RETRY_DELAYS_MS.length) {
          const delayMs = LLMEngine.GENERATE_BUSY_RETRY_DELAYS_MS[retries]!;
          retries += 1;
          console.warn("[OfflineMate] LLM generate busy after interrupt; retrying in", delayMs, "ms");
          this.interrupt();
          await this.sleep(delayMs);
          continue;
        }
        throw error;
      } finally {
        if (this.streamCallback === stream) this.streamCallback = null;
      }
    }
  }

  private thinkPrefix() {
    return this.loadedStartsInThink ? "<think>" : "";
  }

  /** The finished text with the opening tag the chat template wrote (empty stays empty, so callers keep their streamed text). */
  private withThinkPrefix(text: string) {
    return text && !text.startsWith("<think>") ? `${this.thinkPrefix()}${text}` : text;
  }

  interrupt() {
    if (!this.llm || (!this.isLoaded && !this.loadInFlight)) {
      return;
    }
    this.lastInterruptAtMs = Date.now();
    if (this.generationInFlight) this.runEndedEarly = "stopped";
    try {
      if (typeof (this.llm as { interrupt?: () => void }).interrupt === "function") {
        (this.llm as { interrupt: () => void }).interrupt();
      }
    } catch (error) {
      const code = (error as { code?: number })?.code;
      const msg = error instanceof Error ? error.message : String(error);
      if (code === 102 || /not loaded/i.test(msg)) {
        return;
      }
      console.warn("[OfflineMate] LLM interrupt failed:", error);
    }
  }

  unload() {
    const m = this.llm;
    this.llm = null;
    this.isLoaded = false;
    this.initializedTier = null;
    this.initializedModelId = null;
    if (!m) return;
    if (this.generationInFlight) this.runEndedEarly = "stopped";
    if (typeof (m as { interrupt?: () => void }).interrupt === "function") {
      try {
        (m as { interrupt: () => void }).interrupt();
      } catch (e) {
        const code = (e as { code?: number })?.code;
        const msg = e instanceof Error ? e.message : String(e);
        if (code !== 102 && !/not loaded/i.test(msg)) {
          console.warn("[OfflineMate] LLM interrupt before unload failed:", e);
        }
      }
    }
    const running = this.generationInFlight;
    const sinceLast = Date.now() - this.lastGenerationSettledAt;
    if (!running && sinceLast >= LLMEngine.DISPOSE_SETTLE_MS) {
      this.deleteModule(m);
      return;
    }
    // A reply is still being written, or one just ended: free the model once the interrupted generate
    // returns and the native runner has had time to finish.
    const dispose = this.waitUntilSettled(running).then(() => this.deleteModule(m));
    this.pendingDispose = dispose;
    void dispose.then(() => {
      if (this.pendingDispose === dispose) this.pendingDispose = null;
    });
  }
}

export const llmEngine = new LLMEngine();

