import { useCallback, useEffect, useMemo } from "react";
import { Alert } from "react-native";
import { llmEngine, turnSendsImage } from "@/ai/llm-engine";
import {
  getFallbackTier,
  getTierSpec,
  resolveModelForTier,
  visionUnsupportedMessage,
} from "@/ai/model-registry";
import { asksToSearchWeb, normalizeIntentInput, routeIntent, type IntentType } from "@/ai/intent-router";
import { buildLocalDateTimeAnswer } from "@/utils/local-datetime";
import { answerArithmetic } from "@/utils/arithmetic";
import { retrieveContextForQuery } from "@/ai/rag-pipeline";
import { buildKeywordNotesReply, searchNotesByKeywords } from "@/context/keyword-notes";
import { buildPrompt } from "@/ai/prompt-builder";
import type { DecodedCode } from "@/native/code-reader";
import { asksAboutCode, codesForModel, codesReply, readPhotoCodes } from "@/utils/photo-codes";
import {
  noteQuestionStandsAlone,
  photoQuestionPrompt,
  refersBack,
  repeatsEarlierReply,
  withoutHistory,
  withPreviousQuestion,
} from "@/ai/repeat-guard";
import { ReplyQueue } from "@/ai/reply-queue";
import {
  FIRST_TEXT_TIMEOUT_MS,
  FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS,
  startReply,
  type ReplyResult,
} from "@/ai/reply-run";
import { answerPersonalLookup } from "@/context/personal-lookup";
import { rememberConfirmation, rememberedText } from "@/context/remember";
import { asksAboutSaved, canReplyWhenNothingFound, replyWhenNothingFound, unclearFollowUpReply } from "@/context/saved-reply";
import { filterArgsForTool, getToolByName, selectToolFromInput, type Tool } from "@/tools/tool-registry";
import { toolTitle } from "@/tools/tool-display";
import { WEB_SEARCH_NO_RESULTS_PREFIX } from "@/tools/search-tool";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { noteSuccessfulReply } from "@/stores/review-store";
import { trackExecutorchDownload, type ExecutorchDownload } from "@/ai/executorch-download";
import {
  DownloadCancelledError,
  downloadTierChatModel,
  getTierChatAssetReadiness,
  isTokenizerAssetId,
  removeTruncatedChatModel,
} from "@/ai/model-manager";
import { speak } from "@/voice/tts-engine";
import { pickDownloadedTier } from "@/utils/tier-recommendation";
import { withForegroundTimeout } from "@/utils/foreground-timeout";
import { getImportantMemories, saveImportantMemory } from "@/context/long-term-memory";
import { executePlanSteps, fallbackToolFor, planStepsFromPrompt, planWithoutModel } from "@/ai/agent-planner";
import {
  claimsEventChange,
  claimsReminderChange,
  claimsReminderDelete,
  NO_EVENT_CHANGED,
  cleanModelOutput,
  looksLikeToolEcho,
  NO_REMINDER_CHANGED,
  NO_REMINDER_DELETED,
  stripControlCodes,
} from "@/ai/output-guard";
import {
  asksForReminderList,
  asksToDeleteReminder,
  changeLastReminder,
  deleteReminders,
  REMINDER_REPLY,
  listReminders,
} from "@/tools/reminders-tool";
import { buildDeterministicToolReply, usesDeterministicToolReplies } from "@/ai/tool-reply";
import { EVENT_REPLY, moveLastEvent, NO_CALENDAR_TO_ADD } from "@/tools/calendar-tool";
import { reminderCorrection } from "@/tools/reminder-parser";
import { asksToDeleteEvent, CALENDAR_BUTTON, eventDeleteReply } from "@/tools/event-delete";
import { setToolConversation } from "@/tools/tool-context";
import { ragAnswerOrFallback } from "@/ai/rag-grounding";
import { parseThinkTaggedContent, toThinkingLines } from "@/ai/think-parser";
import { runAgenticSearchFlow } from "@/ai/agentic-search-flow";
import { buildWebAnswerMessages, checkedWebAnswer, wantsLivePages, webResultsReply } from "@/tools/web-results";
import { parseToolActionDecision } from "@/ai/tool-action-schema";
import { isEnabled } from "@/config/feature-flags";
import { approximateTokenCount } from "@/utils/tokenizer";
import { stripTokPerSecLines } from "@/utils/tok-per-sec";
import type {
  ChatMessage,
  IncompleteReason,
  MessageLink,
  ModelSetupKind,
  ModelTier,
  ToolResult,
} from "@/types/assistant";

/** Outside the hook, so a reply keeps its place in the queue if the Chat screen is recreated. */
const replyQueue = new ReplyQueue((ids) => useChatStore.getState().setReplyQueue(ids));

/** Cold load from storage + runtime init can take several minutes on mid-range phones; partial downloads also stall until complete. */
const MODEL_INIT_TIMEOUT_MS = 300_000;
const TOOL_TIMEOUT_MS = 15_000;
/** If the model file reports progress but bytes stop moving for this long, treat as stalled. */
const LLM_DOWNLOAD_STALL_MS = 15 * 60 * 1000;
/** How often we re-check idle deadline vs download state during LLM init. */
const LLM_INIT_POLL_MS = 30_000;

let llmIdleCheckpointMs = Date.now();
let lastLlmDownloadProgressAt = 0;
/** ExecuTorch's own download while Chat loads a model; shown and cancelled in `DownloadOverlay`. */
let llmInitDownload: ExecutorchDownload | null = null;
let llmInitDownloading = false;

function setLlmInitDownloadContext(tier: ModelTier, modelId?: string | null) {
  endLlmInitDownload();
  const spec = resolveModelForTier(tier, modelId);
  llmInitDownload = trackExecutorchDownload(
    "assistant",
    spec.runtime.modelSource,
    spec.estimatedSizeMb * 1024 * 1024,
    "Chat model",
  );
}

/** Always call when a load ends, or its progress screen would stay on top of the app. */
function endLlmInitDownload() {
  llmInitDownload?.end();
  llmInitDownload = null;
  llmInitDownloading = false;
}

/** The user cancelled the download during a load: say the model isn't here, not that it's broken. */
function throwIfDownloadCancelled(tier: ModelTier) {
  if (llmInitDownload?.wasCancelled()) throw new ModelSetupError(tier, notDownloadedMessage(tier), "not-downloaded");
}

function isLlmAssetDownloading(): boolean {
  return llmInitDownloading;
}

/** ExecuTorch only invokes this while the model binary is fetched from a remote URL. */
function reportLlmInitDownloadProgress(progress: number) {
  const p = Math.min(1, Math.max(0, progress));
  if (p < 1) {
    lastLlmDownloadProgressAt = Date.now();
    llmInitDownloading = llmInitDownload !== null && !llmInitDownload.wasCancelled();
    llmInitDownload?.onProgress(p);
  } else {
    llmInitDownloading = false;
    llmInitDownload?.onProgress(1);
    llmIdleCheckpointMs = Date.now();
  }
}

/**
 * Enforces `idleDeadlineMs` only while we are not actively downloading the LLM binary
 * (ExecuTorch progress still below 1). While downloading, the timer does not fire; only stall detection applies.
 * When the model file reaches 100%, `reportLlmInitDownloadProgress` resets the idle checkpoint for tokenizer/configure.
 */
function withIdleDeadlineUnlessDownloading<T>(
  promise: Promise<T>,
  idleDeadlineMs: number,
  timeoutMessage: string,
  onTimeout?: () => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimer();
      try {
        onTimeout?.();
      } catch (timeoutError) {
        console.warn("[OfflineMate] Timeout handler failed:", timeoutError);
      }
      reject(new Error(message));
    };

    const scheduleNext = () => {
      if (settled) return;
      clearTimer();
      timer = setTimeout(tick, LLM_INIT_POLL_MS);
    };

    const tick = () => {
      if (settled) return;
      if (isLlmAssetDownloading()) {
        if (
          lastLlmDownloadProgressAt > 0 &&
          Date.now() - lastLlmDownloadProgressAt >= LLM_DOWNLOAD_STALL_MS
        ) {
          fail("Model download stalled. Check your connection and try again.");
          return;
        }
        scheduleNext();
        return;
      }
      if (Date.now() - llmIdleCheckpointMs >= idleDeadlineMs) {
        fail(timeoutMessage);
        return;
      }
      scheduleNext();
    };

    timer = setTimeout(tick, 0);
    promise
      .then((value) => {
        if (settled) return;
        settled = true;
        clearTimer();
        resolve(value);
      })
      .catch((error) => {
        if (settled) return;
        settled = true;
        clearTimer();
        reject(error);
      });
  });
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string,
  onTimeout?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        onTimeout?.();
      } catch (timeoutError) {
        console.warn("[OfflineMate] Timeout handler failed:", timeoutError);
      }
      reject(new Error(timeoutMessage));
    }, ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

function createMessage(role: ChatMessage["role"], content: string): ChatMessage {
  return { id: `${role}-${Date.now()}-${Math.random()}`, role, content, createdAt: Date.now() };
}

/**
 * Below this, the span after the first token batch is too short to time (two batches can arrive a
 * few ms apart), so the speed falls back to the whole call, prompt reading included.
 */
const MIN_GENERATION_WINDOW_MS = 300;

function estimateTokensPerSecond(text: string, elapsedMs: number): number | null {
  if (!text.trim() || elapsedMs <= 0) return null;
  const tokenCount = approximateTokenCount(text);
  if (tokenCount <= 0) return null;
  return tokenCount / Math.max(elapsedMs / 1000, 0.001);
}

/** The speed is kept on the message (ChatBubble shows it) so it never enters the reply text or the prompt. */
function createAssistantMessage(content: string, tokensPerSecond: number | null, links?: MessageLink[]): ChatMessage {
  return { ...createMessage("assistant", content), tokensPerSecond, ...(links?.length ? { links } : {}) };
}

/** Model load/download failure the user fixes from the tier's model picker in Settings. */
export type SendMessageOptions = {
  /** Gallery image (app-private `file://` copy) sent with the prompt to a vision model. */
  imageUri?: string;
};

export const DEFAULT_IMAGE_PROMPT = "Describe this image.";

export class ModelSetupError extends Error {
  constructor(
    readonly tier: ModelTier,
    message: string,
    /** Lets Chat show "Almost ready" with a Download button instead of an error. */
    readonly kind: ModelSetupKind = "load-failed",
  ) {
    super(message);
    this.name = "ModelSetupError";
  }
}

/** Chat's message when a size's model isn't on the phone; its button opens the download. */
function notDownloadedMessage(tier: ModelTier): string {
  return `Your ${getTierSpec(tier).label} assistant isn't on this phone yet. It's a one-time download; after that it works without internet.`;
}

/** Chat's message when a model is downloaded but won't start; its button opens it in Settings. */
function couldNotStartMessage(tier: ModelTier): string {
  return `The ${getTierSpec(tier).label} assistant couldn't start. In Settings you can download it again (Re-download fixes a damaged download), or choose a smaller size.`;
}

async function assertChatAssetsReady(tier: ModelTier, modelId?: string | null): Promise<void> {
  const active = resolveModelForTier(tier, modelId);
  const primary = getTierSpec(tier).primary;
  if (active.id !== primary.id) {
    // Tier alternates can download via ExecuTorch on first chat load.
    return;
  }
  const readiness = await getTierChatAssetReadiness(tier, modelId);
  if (readiness.ready) return;
  if (readiness.missingAssets.every((asset) => isTokenizerAssetId(asset.id))) {
    // Weights are on disk but tokenizer files are not (e.g. installs from before tokenizers were
    // stored per model). Fetch the small JSON files instead of sending the user back to onboarding.
    await downloadTierChatModel(tier, modelId);
    return;
  }
  const missing = readiness.missingAssets
    .map((asset) => asset.id)
    .slice(0, 4)
    .join(", ");
  const tierName = getTierSpec(tier).label;
  console.warn("[OfflineMate] Chat assets missing:", tierName, missing);
  throw new ModelSetupError(tier, notDownloadedMessage(tier), "not-downloaded");
}

/**
 * What to say when a tool takes too long. The tool keeps going, so a reminder or event can still be added: asking again
 * then added it twice. Both now skip one that's already there, so asking again is safe.
 */
function toolTimeoutMessage(toolName: string): string {
  if (toolName === "reminders.set") {
    return 'Setting the reminder took too long, but it may have been set. To check, ask "What reminders do I have?" Asking again won\'t set it twice.';
  }
  if (toolName === "calendar.createEvent") {
    return "Adding the event took too long, but it may have been added. Check your calendar. Asking again won't add it twice.";
  }
  return `${toolTitle(toolName)} took too long. Please try a simpler request.`;
}

/** Asks before deleting more than one reminder: they can't be brought back. */
function confirmDeleteReminders(count: number): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      `Delete ${count} reminders?`,
      "They can't be brought back.",
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Delete", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Ask before switching to a smaller tier after primary model init fails. */
function confirmModelFallback(failedTier: "full" | "standard", fallbackTier: "standard" | "lite"): Promise<boolean> {
  const failedName = getTierSpec(failedTier).label;
  const fallbackName = getTierSpec(fallbackTier).label;
  return new Promise((resolve) => {
    Alert.alert(
      "Model could not load",
      `The ${failedName} model did not start (timeout, missing files, or not enough memory). Switch to ${fallbackName}? Your choice is saved in Settings.`,
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: `Use ${fallbackName}`, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

function extractPlannerPayload(raw: string): { steps: unknown[] } | null {
  const fenced = raw.match(/```json\s*([\s\S]*?)```/i);
  const payload = fenced?.[1] ?? raw;
  const firstCurly = payload.indexOf("{");
  const lastCurly = payload.lastIndexOf("}");
  if (firstCurly === -1 || lastCurly === -1 || lastCurly <= firstCurly) return null;
  try {
    const parsed = JSON.parse(payload.slice(firstCurly, lastCurly + 1)) as { steps?: unknown };
    if (Array.isArray(parsed.steps)) return { steps: parsed.steps };
  } catch {
    // ignore parse error
  }
  return null;
}

function isPlannerLeak(text: string): boolean {
  return extractPlannerPayload(text) !== null;
}

/** Model echoed agentic search decision (JSON or key:value) instead of natural language. */
function looksLikeAgenticDecisionLeak(text: string): boolean {
  const t = text.trim();
  if (parseToolActionDecision(t) !== null) return true;
  if (/\bdecision\s*:\s*["']?(use_tool|answer_direct)/i.test(text) && /\btoolname\s*:/i.test(text)) return true;
  if (/\bdecision\s*:\s*["']?(use_tool|answer_direct)/i.test(text) && /\bquery\s*:/i.test(text)) return true;
  return false;
}

function summarizeToolResult(toolResult?: string): string | null {
  if (!toolResult) return null;
  // Web results are a list; the first line alone was a bare page title ("- Tokyo Population 2026")
  // when the model couldn't phrase an answer. Show the top results instead.
  if (toolResult.trimStart().startsWith("search.web:")) {
    const lines = toolResult
      .replace(/^\s*search\.web:\s*/, "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith("- "))
      .slice(0, 3);
    if (lines.length > 0) return `Here's what I found online:\n${lines.join("\n")}`;
  }
  const firstNonPlan = toolResult
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.toLowerCase().startsWith("plan:"));
  if (!firstNonPlan) return null;
  const colonIndex = firstNonPlan.indexOf(":");
  if (colonIndex !== -1 && colonIndex < firstNonPlan.length - 1) {
    return firstNonPlan.slice(colonIndex + 1).trim();
  }
  return firstNonPlan;
}

const NO_THINKING: string[] = [];

export function useLLMChat() {
  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const allMessages = useChatStore((s) => s.messages);
  const createConversation = useChatStore((s) => s.createConversation);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const renameConversation = useChatStore((s) => s.renameConversation);
  const clearMessages = useChatStore((s) => s.clearMessages);
  const pushMessage = useChatStore((s) => s.pushMessage);
  const setError = useChatStore((s) => s.setError);
  const error = useChatStore((s) => (s.activeConversationId ? (s.errors[s.activeConversationId] ?? null) : null));
  const queuedIds = useChatStore((s) => s.replyQueue);
  // Where the open chat is in the queue: 0 is being answered, more is waiting, and -1 is neither.
  const queuePosition = activeConversationId ? queuedIds.indexOf(activeConversationId) : -1;
  const isLoading = queuePosition !== -1;
  const isWaiting = queuePosition > 0;
  // Only the chat being answered shows its text. Other chats get constant values, so they don't redraw for it.
  const isAnswering = (s: { replyQueue: string[]; activeConversationId: string | null }) =>
    s.activeConversationId !== null && s.replyQueue[0] === s.activeConversationId;
  const streamingResponse = useChatStore((s) => (isAnswering(s) ? s.streamingResponse : ""));
  const streamingThinking = useChatStore((s) => (isAnswering(s) ? s.streamingThinking : NO_THINKING));
  const streamingHasThinkTag = useChatStore((s) => isAnswering(s) && s.streamingHasThinkTag);
  const streamingThinkClosed = useChatStore((s) => isAnswering(s) && s.streamingThinkClosed);
  const setStreamingResponse = useChatStore((s) => s.setStreamingResponse);
  const setStreamingThinking = useChatStore((s) => s.setStreamingThinking);
  const setStreamingHasThinkTag = useChatStore((s) => s.setStreamingHasThinkTag);
  const setStreamingThinkClosed = useChatStore((s) => s.setStreamingThinkClosed);
  const setTier = useSettingsStore((s) => s.setSelectedTier);
  const messages = useMemo(
    () => (activeConversationId ? allMessages.filter((m) => m.conversationId === activeConversationId) : []),
    [activeConversationId, allMessages],
  );

  const startNewConversation = useCallback((seedTitle?: string) => {
    createConversation(seedTitle);
  }, [createConversation]);

  /** Stops only the open chat's reply, or takes its question out of the queue. */
  const stopGeneration = useCallback(() => {
    const id = useChatStore.getState().activeConversationId;
    if (id) replyQueue.stop(id);
  }, []);

  // A deleted chat's reply would only keep the others waiting.
  useEffect(() => {
    for (const id of queuedIds) {
      if (!conversations.some((c) => c.id === id)) replyQueue.stop(id);
    }
  }, [conversations, queuedIds]);

  const sendMessage = useCallback(
    async (content: string, options?: SendMessageOptions) => {
      const imageUri = options?.imageUri;
      // An image on its own still needs a question; ask for a description by default.
      const cleaned = content.trim() || (imageUri ? DEFAULT_IMAGE_PROMPT : "");
      if (!cleaned) return;
      const requestConversationId =
        useChatStore.getState().activeConversationId ?? createConversation(cleaned);
      // Already being answered or waiting. Send is Stop then, so this is only for a double tap.
      if (useChatStore.getState().replyQueue.includes(requestConversationId)) return;
      const userMessage: ChatMessage = imageUri
        ? { ...createMessage("user", cleaned), imageUri }
        : createMessage("user", cleaned);
      pushMessage(userMessage, requestConversationId);
      const memory = rememberedText(cleaned);
      if (memory) saveImportantMemory(memory);
      setError(requestConversationId, null);
      // Join only after everything above, which can fail: a place in the queue that's never finished would
      // block every chat. From `try` on, `finally` always finishes it.
      const ticket = replyQueue.join(requestConversationId);
      if (!ticket) return;
      if (!(await ticket.turn)) {
        // Stopped while waiting, so there's nothing to clean up.
        pushMessage(createAssistantMessage("Stopped before the answer started.", null), requestConversationId);
        return;
      }
      // Reminders and events set during this turn belong to this chat, so a correction in another chat can't move them.
      setToolConversation(requestConversationId);
      // Read now, not when it was sent: the model or voice setting may have changed while this waited.
      const { selectedTier: tier, tierModelIds, voiceEnabled } = useSettingsStore.getState();
      /** The reply being written, so Stop also works before its first words or if the model is stuck. */
      let activeReply: ReturnType<typeof startReply> | null = null;
      ticket.onStop = () => {
        if (activeReply) activeReply.stop();
        else llmEngine.interrupt();
      };
      setStreamingResponse("");
      setStreamingThinking([]);
      setStreamingHasThinkTag(false);
      setStreamingThinkClosed(false);
      // Only clean replies count toward the review prompt: no error, failed tool, tier fallback or canned fallback copy.
      let replyWasClean = true;
      /** The last web search failed, so there are no results to summarise, only a message for the user. */
      let webSearchFailed = false;
      /** Buttons for the last web search's pages. */
      let webLinks: MessageLink[] = [];
      /** Every tool call goes through here, so a failed or timed-out tool always marks the reply as not clean. */
      const runTool = async (tool: Tool, args: Record<string, string>, timeoutMessage: string): Promise<ToolResult> => {
        try {
          // Foreground time only: a permission dialog the tool opens doesn't count against it.
          const result = await withForegroundTimeout(tool.execute(args), tool.timeoutMs ?? TOOL_TIMEOUT_MS, timeoutMessage);
          if (!result.ok) replyWasClean = false;
          if (tool.name === "search.web") {
            webSearchFailed = !result.ok;
            // Here, because not every path that searches the web sees the tool's links.
            webLinks = result.ok ? (result.links ?? []) : [];
          }
          return result;
        } catch (err) {
          replyWasClean = false;
          if (tool.name === "search.web") {
            webSearchFailed = true;
            webLinks = [];
          }
          throw err;
        }
      };
      try {
        if (memory && !imageUri) {
          // A fixed confirmation: small models answered "remember my locker code is 42" with a made-up
          // "Note saved: 42" (found testing 0.14.0 on Light).
          const reply = rememberConfirmation(memory);
          setStreamingResponse(reply);
          pushMessage(createAssistantMessage(reply, null), requestConversationId);
          console.log(`[OfflineMate] Memory saved: ${JSON.stringify(reply)}`);
          if (voiceEnabled) await speak(reply);
          return;
        }
        // QR codes and barcodes: the vision model can't read them, so the app does (photo-codes.ts). If the question
        // is about the code, the app answers without loading the model; otherwise the model gets what it says.
        let photoCodes: DecodedCode[] = [];
        if (imageUri) {
          photoCodes = await readPhotoCodes(imageUri);
          if (photoCodes.length && asksAboutCode(cleaned, DEFAULT_IMAGE_PROMPT)) {
            const { text, links } = codesReply(photoCodes);
            setStreamingResponse(text);
            pushMessage(createAssistantMessage(text, null, links), requestConversationId);
            console.log(`[OfflineMate] Code reply: ${JSON.stringify(text)}`);
            if (voiceEnabled) await speak(text);
            return;
          }
        }
        // "Delete reminder 2", "cancel my Saturday reminder": the app deletes it. The model can't, and the word
        // "reminder" would otherwise send it to the set-a-reminder tool.
        if (!imageUri && asksToDeleteReminder(cleaned)) {
          let reply: string;
          try {
            // "Cancel that reminder" means the one just set only right after this chat's "Reminder set …".
            const before = useChatStore
              .getState()
              .messages.filter((m) => m.conversationId === requestConversationId && m.id !== userMessage.id)
              .at(-1);
            reply = await deleteReminders(cleaned, confirmDeleteReminders, new Date(), {
              conversationId: requestConversationId,
              afterReminderReply: before?.role === "assistant" && REMINDER_REPLY.test(before.content),
            });
          } catch (err) {
            console.warn("[OfflineMate] Deleting reminders failed:", err);
            reply = "I couldn't delete the reminder. Please try again.";
          }
          setStreamingResponse(reply);
          pushMessage(createAssistantMessage(reply, null), requestConversationId);
          console.log(`[OfflineMate] Reminder delete: ${JSON.stringify(reply)}`);
          if (voiceEnabled) await speak(reply);
          return;
        }
        // "Remove appointment", "cancel my meeting with Ali": the app can't delete events, so it says where to.
        if (!imageUri) {
          const before = useChatStore
            .getState()
            .messages.filter((m) => m.conversationId === requestConversationId && m.id !== userMessage.id)
            .at(-1);
          const afterEvent = before?.role === "assistant" && EVENT_REPLY.test(before.content);
          if (asksToDeleteEvent(cleaned, afterEvent)) {
            const reply = eventDeleteReply(afterEvent ? before?.content.match(/"([^"\n]+)"/)?.[1] : null);
            setStreamingResponse(reply);
            pushMessage(createAssistantMessage(reply, null, [CALENDAR_BUTTON]), requestConversationId);
            console.log(`[OfflineMate] Event delete: ${JSON.stringify(reply)}`);
            if (voiceEnabled) await speak(reply);
            return;
          }
        }
        // "What reminders do I have?": read from the phone. Otherwise the word "reminder" sends it to the set-a-reminder
        // tool, and the model can't know what's set.
        if (!imageUri && asksForReminderList(cleaned)) {
          let list: string;
          try {
            list = await listReminders(new Date(), requestConversationId);
          } catch (err) {
            console.warn("[OfflineMate] Reading reminders failed:", err);
            list = "I couldn't read your reminders. Please try again.";
          }
          setStreamingResponse(list);
          pushMessage(createAssistantMessage(list, null), requestConversationId);
          console.log(`[OfflineMate] Reminder list: ${JSON.stringify(list)}`);
          if (voiceEnabled) await speak(list);
          return;
        }
        // "I said 10 am" right after "Reminder set for …": move that reminder. The model only claimed it had.
        if (!imageUri) {
          const earlier = useChatStore
            .getState()
            .messages.filter((m) => m.conversationId === requestConversationId && m.id !== userMessage.id);
          const previous = earlier[earlier.length - 1];
          if (previous?.role === "assistant" && REMINDER_REPLY.test(previous.content)) {
            const changed = await changeLastReminder(cleaned, requestConversationId);
            if (changed) {
              setStreamingResponse(changed);
              pushMessage(createAssistantMessage(changed, null), requestConversationId);
              console.log(`[OfflineMate] Reminder correction: ${JSON.stringify(changed)}`);
              if (voiceEnabled) await speak(changed);
              return;
            }
          }
          // "Make it 4 pm" right after 'Added "Dentist appointment" …': move that event. Before, a second one was added.
          if (previous?.role === "assistant" && EVENT_REPLY.test(previous.content)) {
            const moved = await moveLastEvent(cleaned, new Date(), requestConversationId);
            if (moved) {
              setStreamingResponse(moved);
              pushMessage(createAssistantMessage(moved, null), requestConversationId);
              console.log(`[OfflineMate] Event correction: ${JSON.stringify(moved)}`);
              if (voiceEnabled) await speak(moved);
              return;
            }
          }
          // "Make it 8 pm" after "There's no calendar on this phone…": nothing was added. The model copied that reply,
          // once garbled ("…to make it. Ask a Google account…", Light, Chromebook emulator, 0.15.0 testing).
          if (previous?.role === "assistant" && previous.content === NO_CALENDAR_TO_ADD && reminderCorrection(cleaned) !== null) {
            setStreamingResponse(NO_CALENDAR_TO_ADD);
            pushMessage(createAssistantMessage(NO_CALENDAR_TO_ADD, null), requestConversationId);
            console.log("[OfflineMate] Event correction with no calendar");
            if (voiceEnabled) await speak(NO_CALENDAR_TO_ADD);
            return;
          }
        }
        // If the selected size isn't downloaded (picked but the download was skipped or cancelled), use
        // a size that is, and select it so the badge and Settings say what's answering.
        let activeTier = await pickDownloadedTier(tier, (t) =>
          getTierChatAssetReadiness(t, tierModelIds[t] ?? null)
            .then((r) => r.ready)
            .catch(() => false),
        );
        if (activeTier !== tier) {
          console.log("[OfflineMate] Selected tier not downloaded; using downloaded tier:", tier, "->", activeTier);
          setTier(activeTier);
        }
        const activeModelId = tierModelIds[activeTier] ?? null;
        let initError: Error | null = null;
        if (imageUri) {
          // Check before loading so a text-only model is not loaded just to reject the image.
          const visionError = visionUnsupportedMessage(activeTier, activeModelId);
          if (visionError) throw new ModelSetupError(activeTier, visionError, "no-vision");
        }
        const llmInitOpts = {
          modelId: activeModelId,
          onDownloadProgress: reportLlmInitDownloadProgress,
        };
        try {
          try {
            await assertChatAssetsReady(activeTier, activeModelId);
            llmIdleCheckpointMs = Date.now();
            lastLlmDownloadProgressAt = 0;
            setLlmInitDownloadContext(activeTier, activeModelId);
            await withIdleDeadlineUnlessDownloading(
              llmEngine.initialize(activeTier, llmInitOpts),
              MODEL_INIT_TIMEOUT_MS,
              "The model took too long to start. Make sure it shows Downloaded in Settings, then try again. On slower phones the first start can take a few minutes.",
              () => llmEngine.cancelPendingLoad(),
            );
          } catch (err) {
            throwIfDownloadCancelled(activeTier);
            // Cancelled while fetching missing tokenizer files.
            if (err instanceof DownloadCancelledError) {
              throw new ModelSetupError(activeTier, notDownloadedMessage(activeTier), "not-downloaded");
            }
            initError = err instanceof Error ? err : new Error(String(err));
            console.error("[OfflineMate] LLM init failed for tier:", tier, initError.message, initError);
            const fallback = getFallbackTier(tier);
            const tierName = getTierSpec(tier).label;
            if (!(initError instanceof ModelSetupError) && (await removeTruncatedChatModel(tier, activeModelId))) {
              // Files were present but short (interrupted download): the fix is downloading, not switching tier.
              throw new ModelSetupError(
                tier,
                `The ${tierName} download didn't finish, so it was removed. Download it again to start chatting.`,
                "not-downloaded",
              );
            }
            if (initError instanceof ModelSetupError && !fallback) {
              // "Not downloaded yet" from assertChatAssetsReady: show it as is.
              throw initError;
            }
            if (fallback) {
              replyWasClean = false;
              const proceed = await confirmModelFallback(tier as "full" | "standard", fallback);
              if (!proceed) {
                throw initError instanceof ModelSetupError
                  ? initError
                  : new ModelSetupError(tier, couldNotStartMessage(tier));
              }
              activeTier = fallback;
              setTier(fallback);
              const fallbackModelId = tierModelIds[activeTier] ?? null;
              await assertChatAssetsReady(activeTier, fallbackModelId);
              // Let native download/load settle so Lite init does not hit "Already downloading this file" (ExecuTorch 181).
              await new Promise((r) => setTimeout(r, 1500));
              try {
                llmIdleCheckpointMs = Date.now();
                lastLlmDownloadProgressAt = 0;
                setLlmInitDownloadContext(activeTier, fallbackModelId);
                await withIdleDeadlineUnlessDownloading(
                  llmEngine.initialize(activeTier, {
                    modelId: fallbackModelId,
                    onDownloadProgress: reportLlmInitDownloadProgress,
                  }),
                  MODEL_INIT_TIMEOUT_MS,
                  "The Light model took too long to start. Make sure it shows Downloaded in Settings, or try again in a few minutes.",
                  () => llmEngine.cancelPendingLoad(),
                );
              } catch (fallbackErr) {
                throwIfDownloadCancelled(activeTier);
                const fb = fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr));
                console.error("[OfflineMate] LLM init failed for fallback tier:", fallback, fb.message, fb);
                throw new ModelSetupError(
                  fallback,
                  `The assistant couldn't start. In Settings you can download it again, or choose a smaller size. The first start after installing can take a few minutes on some phones.`,
                );
              }
            } else {
              console.error("[OfflineMate] LLM init failed (no fallback tier).", initError?.message, initError);
              throw new ModelSetupError(tier, couldNotStartMessage(tier));
            }
          }
        } finally {
          endLlmInitDownload();
        }

        if (imageUri) {
          // A failed load may have fallen back to a smaller tier whose model has no vision.
          const visionError = visionUnsupportedMessage(activeTier, tierModelIds[activeTier] ?? null);
          if (visionError) throw new ModelSetupError(activeTier, visionError, "no-vision");
        }
        // Image questions go straight to the vision model: no tools, notes search or web search.
        const intent: IntentType = imageUri ? "direct" : routeIntent(cleaned);
        console.log("[OfflineMate] User:", JSON.stringify(cleaned));
        console.log("[OfflineMate] Intent:", intent, "prompt length:", cleaned.length);
        let contextSnippets: string[] = [];
        let toolResult: string | undefined;
        // Buttons the tools returned (a calendar event's Join link), shown under the reply.
        const replyLinks: MessageLink[] = [];
        let planSummary: string | undefined;
        let agenticDirectAnswer: string | undefined;
        let needsPostInterruptDelay = false;

        // A message that is only a sum is worked out here: the model got "What is 12 x13 - 12" wrong or wrote
        // LaTeX (testing 0.15.0).
        const sumAnswer = imageUri || intent === "datetime" ? null : answerArithmetic(cleaned);
        if (intent === "datetime" || sumAnswer) {
          const localDateTime = sumAnswer ?? buildLocalDateTimeAnswer(cleaned);
          if (localDateTime) {
            const spokenOutput = cleanModelOutput(localDateTime);
            const finalOutput = spokenOutput;
            setStreamingHasThinkTag(false);
            setStreamingThinkClosed(true);
            setStreamingThinking([]);
            setStreamingResponse(finalOutput);
            pushMessage(createAssistantMessage(finalOutput, null), requestConversationId);
            if (voiceEnabled) {
              console.log("[OfflineMate] Chat: voice on, speaking local datetime response");
              await speak(spokenOutput);
            }
            console.log(
              `[OfflineMate] Assistant delivered: intent=${sumAnswer ? "arithmetic" : intent} finalLen=${finalOutput.length} text=${JSON.stringify(finalOutput)}`,
            );
            return;
          }
        }

        // Not for "context" questions ("What did I save about…"): those search the notes below.
        // Not `activeModelId`: a failed load may have fallen back to another size.
        const modelForgets = resolveModelForTier(activeTier, tierModelIds[activeTier] ?? null).forgetsDetails === true;
        // If Stop was pressed while the model was loading, the usual path below ends the reply.
        if (!imageUri && intent === "direct" && !ticket.stopped) {
          let recalled: string | null = null;
          try {
            recalled = answerPersonalLookup({
              question: cleaned,
              earlier: useChatStore
                .getState()
                .messages.filter((m) => m.conversationId === requestConversationId)
                .slice(0, -1),
              memories: getImportantMemories(50).map((m) => m.content),
              modelForgets,
              isLite: activeTier === "lite",
            });
          } catch (err) {
            console.warn("[OfflineMate] Looking up the user's details failed:", err);
          }
          if (recalled) {
            setStreamingResponse(recalled);
            pushMessage(createAssistantMessage(recalled, null), requestConversationId);
            console.log(`[OfflineMate] Memory reply: ${JSON.stringify(recalled)}`);
            if (voiceEnabled) await speak(recalled);
            return;
          }
        }

        if (intent === "context" && activeTier === "lite") {
          // Lite has no semantic search, and the 135M model given no notes made an answer up (it copied
          // the previous reply). Search the notes by keyword and reply with what was found instead.
          let notesReply: string | null = null;
          try {
            notesReply = unclearFollowUpReply(cleaned);
            if (notesReply) {
              replyWasClean = false;
            } else {
              const { terms, notes } = searchNotesByKeywords(cleaned);
              // Nothing found for a question that isn't about saved things ("Is it rude to cancel a meeting?"):
              // the model answers it instead.
              notesReply = notes.length > 0 || asksAboutSaved(cleaned) ? buildKeywordNotesReply(terms, notes) : null;
              if (notesReply && notes.length === 0) replyWasClean = false;
            }
          } catch (err) {
            console.warn("[OfflineMate] Lite keyword note search failed:", err);
          }
          if (notesReply) {
            console.log("[OfflineMate] Lite notes reply (keyword search):", JSON.stringify(notesReply.slice(0, 120)));
            setStreamingHasThinkTag(false);
            setStreamingThinkClosed(true);
            setStreamingThinking([]);
            setStreamingResponse(notesReply);
            pushMessage(createAssistantMessage(notesReply, null), requestConversationId);
            if (voiceEnabled) await speak(notesReply);
            return;
          }
        }

        if (intent === "context") {
          contextSnippets = await retrieveContextForQuery(cleaned, activeTier);
          console.log(
            "[OfflineMate] RAG done:",
            "snippets=",
            contextSnippets.length,
            "chars=",
            contextSnippets.reduce((n, s) => n + s.length, 0),
          );
          // If Stop was pressed during the search, the usual path below ends the reply.
          if (contextSnippets.length === 0 && !ticket.stopped && canReplyWhenNothingFound(cleaned)) {
            let saved: ReturnType<typeof replyWhenNothingFound> = null;
            try {
              saved = replyWhenNothingFound(cleaned, getImportantMemories(50).map((m) => m.content));
            } catch (err) {
              console.warn("[OfflineMate] Saved notes fallback failed:", err);
            }
            if (saved) {
              if (!saved.found) replyWasClean = false;
              console.log("[OfflineMate] Notes reply (no passages):", JSON.stringify(saved.text.slice(0, 120)));
              setStreamingHasThinkTag(false);
              setStreamingThinkClosed(true);
              setStreamingThinking([]);
              setStreamingResponse(saved.text);
              pushMessage(createAssistantMessage(saved.text, null), requestConversationId);
              if (voiceEnabled) await speak(saved.text);
              return;
            }
          }
        } else if (
          intent === "tool" ||
          (!imageUri && activeTier === "full" && /\b(and|then|after)\b/i.test(cleaned))
        ) {
          let handledByAgenticSearch = false;
          const selectedTool = selectToolFromInput(cleaned);
          const canTryAgenticSearch =
            isEnabled("agenticSearchEnabled") &&
            activeTier !== "lite" &&
            selectedTool?.name === "search.web";
          console.log(
            "[OfflineMate] Agentic search gate:",
            "enabled=",
            isEnabled("agenticSearchEnabled"),
            "tier=",
            activeTier,
            "selectedTool=",
            selectedTool?.name ?? "(none)",
            "canTry=",
            canTryAgenticSearch,
          );
          if (canTryAgenticSearch) {
            const searchTool = getToolByName("search.web");
            if (searchTool) {
              const correlationId = `agentic-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
              console.log("[OfflineMate] Agentic search start:", correlationId, "user:", JSON.stringify(cleaned));
              setStreamingHasThinkTag(true);
              setStreamingThinkClosed(false);
              setStreamingThinking(["Working out what to search…"]);
              setStreamingResponse("Working out what to search…");
              const searchAbort = new AbortController();
              const agentic = await withTimeout(
                runAgenticSearchFlow({
                  prompt: cleaned,
                  mustSearch: asksToSearchWeb(normalizeIntentInput(cleaned)),
                  generate: (m) => llmEngine.generateWithMaxTokens(m, 150, undefined, searchAbort.signal),
                  executeWebSearch: async (query) => {
                    setStreamingThinking(["Working out what to search…", "Searching the web…"]);
                    setStreamingResponse("Searching the web…");
                    const filtered = filterArgsForTool(searchTool, { query, text: query });
                    const result = await runTool(searchTool, filtered, "Web search timed out. Please try a shorter query.");
                    const payloadText =
                      result.payload && Object.keys(result.payload).length > 0
                        ? `\nPayload: ${JSON.stringify(result.payload)}`
                        : "";
                    return result.message + payloadText;
                  },
                }),
                20000,
                "Agentic search decision timed out.",
                () => {
                  // If it's still waiting to start, it mustn't start later and stop the answer.
                  searchAbort.abort();
                  llmEngine.interrupt();
                },
              ).catch((err) => {
                const reason = err instanceof Error ? err.message : "unknown";
                console.warn("[OfflineMate] Agentic search fallback:", correlationId, reason);
                return { status: "fallback" as const, fallbackReason: reason };
              });
              console.log("[OfflineMate] Agentic flow returned:", agentic.status, "directAnswerLen:", "directAnswer" in agentic ? (agentic.directAnswer?.length ?? 0) : 0, "toolResultLen:", "toolResult" in agentic ? (agentic.toolResult?.length ?? 0) : 0, "fallback:", agentic.fallbackReason ?? "");
              if (agentic.status === "direct" && agentic.directAnswer) {
                const parsed = parseThinkTaggedContent(agentic.directAnswer);
                const content = (parsed.response.trim() || parsed.thinking.trim()).trim();
                console.log("[OfflineMate] Agentic parsed content:", JSON.stringify(content.slice(0, 150)));
                const trivial = /^(okay|ok|yes|sure|no|nope|alright|uh|umm?|no\s+idea|i\s+don'?t\s+know|\.\.\.?)$/i.test(content) || content.length < 3;
                if (!trivial) {
                  agenticDirectAnswer = content;
                  handledByAgenticSearch = true;
                  setStreamingThinking(["Working out what to search…", "Writing the answer…"]);
                  console.log("[OfflineMate] Agentic direct answer accepted, len:", content.length);
                } else {
                  console.log("[OfflineMate] Agentic direct answer rejected (trivial):", JSON.stringify(content));
                }
              } else if (agentic.status === "tool" && agentic.toolResult) {
                setStreamingThinking(["Working out what to search…", "Searching the web…", "Reading the results…"]);
                setStreamingResponse("Reading the results…");
                toolResult = `search.web: ${agentic.toolResult}`;
                handledByAgenticSearch = true;
                console.log(
                  "[OfflineMate] Agentic search tool result:",
                  correlationId,
                  "query:",
                  agentic.extractedQuery ?? "(none)",
                );
              } else {
                const reason = agentic.fallbackReason ?? "fallback";
                const canDirectSearchFallback =
                  reason.toLowerCase().includes("timed out") || reason.toLowerCase().includes("failed to generate");
                if (canDirectSearchFallback) {
                  try {
                    setStreamingThinking(["Working out what to search…", "Searching the web…"]);
                    setStreamingResponse("Searching the web…");
                    const filtered = filterArgsForTool(searchTool, { query: cleaned, text: cleaned });
                    const result = await runTool(searchTool, filtered, "Web search timed out. Please try a shorter query.");
                    const payloadText =
                      result.payload && Object.keys(result.payload).length > 0
                        ? `\nPayload: ${JSON.stringify(result.payload)}`
                        : "";
                    toolResult = `search.web: ${result.message}${payloadText}`;
                    handledByAgenticSearch = true;
                    needsPostInterruptDelay = true;
                    console.log("[OfflineMate] Agentic direct-search fallback used:", correlationId, reason);
                  } catch (fallbackSearchError) {
                    const fallbackMsg =
                      fallbackSearchError instanceof Error ? fallbackSearchError.message : "web search failed";
                    console.warn("[OfflineMate] Agentic direct-search fallback failed:", correlationId, fallbackMsg);
                  }
                }
                if (!handledByAgenticSearch) {
                  console.log("[OfflineMate] Agentic search not used:", correlationId, reason);
                  setStreamingHasThinkTag(false);
                  setStreamingThinkClosed(false);
                  setStreamingThinking([]);
                  setStreamingResponse("");
                }
              }
            }
          }

          if (!handledByAgenticSearch && !agenticDirectAnswer) {
            const planAbort = new AbortController();
            // How long the planner took to start writing and to finish, and what it wrote, so a slow plan
            // can be told apart from a long one.
            const planStartedAt = Date.now();
            let planFirstTokenAt = 0;
            let planText = "";
            const logPlan = (outcome: string) =>
              console.log(
                `[OfflineMate] Planner ${outcome}: ms=${Date.now() - planStartedAt} firstTokenMs=${planFirstTokenAt ? planFirstTokenAt - planStartedAt : "none"} chars=${planText.length} text=${JSON.stringify(planText.slice(0, 600))}`,
              );
            const plainSteps = planWithoutModel(cleaned);
            if (plainSteps) console.log(`[OfflineMate] Planner skipped: one tool (${plainSteps[0].toolName})`);
            const plannedSteps = plainSteps ?? await withTimeout(
              planStepsFromPrompt(
                { prompt: cleaned, maxSteps: activeTier === "full" ? 4 : 2 },
                (plannerMessages) =>
                  llmEngine.generate(
                    plannerMessages,
                    (token) => {
                      planFirstTokenAt ||= Date.now();
                      planText += token;
                    },
                    planAbort.signal,
                  ),
              ),
              20000,
              "Planning timed out. Falling back to direct tool execution.",
              () => {
                logPlan("timed out");
                planAbort.abort();
                llmEngine.interrupt();
              },
            ).then((steps) => {
              logPlan("done");
              return steps;
            }).catch(async () => {
              replyWasClean = false;
              const fallbackTool = fallbackToolFor(cleaned);
              if (!fallbackTool) return [];
              return [
                {
                  id: "1",
                  description: `Execute ${fallbackTool.name}`,
                  toolName: fallbackTool.name,
                  args: { query: cleaned, text: cleaned },
                },
              ];
            });

            const correlationId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            console.log("[OfflineMate] Executing plan steps:", correlationId, plannedSteps.length, plannedSteps.map((s) => s.toolName ?? s.description));
            const execution = await executePlanSteps(plannedSteps, async (toolName, args) => {
              const tool = getToolByName(toolName);
              if (!tool) {
                replyWasClean = false;
                return `${toolTitle(toolName)} is not available.`;
              }
              const filtered = filterArgsForTool(tool, { query: cleaned, text: cleaned, ...args });
              console.log("[OfflineMate] Tool execute:", correlationId, toolName);
              let result;
              try {
                result = await runTool(tool, filtered, toolTimeoutMessage(tool.name));
              } catch (err) {
                const msg = err instanceof Error ? err.message : "Tool execution failed.";
                console.warn("[OfflineMate] Tool failed:", correlationId, toolName, msg);
                return msg;
              }
              if (result.links?.length && tool.name !== "search.web") replyLinks.push(...result.links);
              const payloadText =
                result.payload && Object.keys(result.payload).length > 0
                  ? `\nPayload: ${JSON.stringify(result.payload)}`
                  : "";
              return result.message + payloadText;
            });
            planSummary = execution.planSummary;
            toolResult = execution.toolSummary || toolResult;
            console.log(
              "[OfflineMate] Plan done. Summary:",
              planSummary ?? "(none)",
              "toolResult len:",
              (toolResult ?? "").length,
              "preview:",
              (toolResult ?? "").slice(0, 100),
            );
          }
        }
        if (planSummary) {
          toolResult = [toolResult, `Plan: ${planSummary}`].filter(Boolean).join("\n");
        }

        if (agenticDirectAnswer) {
          const spokenOutput = cleanModelOutput(agenticDirectAnswer);
          const finalOutput = spokenOutput;
          console.log("[OfflineMate] Agentic cleaned output:", JSON.stringify(spokenOutput.slice(0, 120)));
          pushMessage(createAssistantMessage(finalOutput, null), requestConversationId);
          console.log("[OfflineMate] Agentic direct answer delivered");
          if (voiceEnabled) {
            console.log("[OfflineMate] Chat: voice on, speaking direct answer");
            await speak(spokenOutput);
          }
          return;
        }

        replyLinks.push(...webLinks);
        // Only a web search: other tools' messages must still be shown.
        const isWebAnswer =
          intent === "tool" &&
          !webSearchFailed &&
          !!toolResult?.startsWith("search.web:") &&
          !/^(?!search\.web:)[a-z]+\.[a-zA-Z]+:/m.test(toolResult);
        // The list, for Light, for scores and news, and when the model's answer can't be trusted.
        const webList = isWebAnswer && toolResult ? webResultsReply(cleaned, toolResult) : null;

        // Models garble or drop facts from on-device tool output (all of it on Lite), so show the tool's own sentences.
        // A failed web search is the same: Balanced copied its prompt ("User question: … Tool output: …").
        const liteToolReply =
          webList && (activeTier === "lite" || wantsLivePages(cleaned))
            ? webList
            : (intent === "tool" && usesDeterministicToolReplies(activeTier, toolResult)) || (webSearchFailed && toolResult)
              ? buildDeterministicToolReply(toolResult)
              : null;
        if (liteToolReply) {
          const replyText = cleanModelOutput(liteToolReply);
          setStreamingHasThinkTag(false);
          setStreamingThinkClosed(true);
          setStreamingThinking([]);
          setStreamingResponse(replyText);
          pushMessage(createAssistantMessage(replyText, null, replyLinks), requestConversationId);
          console.log(`[OfflineMate] Tool reply (deterministic): ${JSON.stringify(replyText.slice(0, 200))}`);
          if (voiceEnabled) {
            await speak(replyText);
          }
          return;
        }

        if (needsPostInterruptDelay || (intent === "tool" && toolResult)) {
          await new Promise((r) => setTimeout(r, needsPostInterruptDelay ? 500 : 400));
        }

        // Deterministic empty-SERP copy is already a full UX message; synthesis often collapses it to an example fragment.
        const searchToolBody = summarizeToolResult(toolResult ?? "");
        if (
          intent === "tool" &&
          toolResult?.startsWith("search.web:") &&
          searchToolBody &&
          searchToolBody.startsWith(WEB_SEARCH_NO_RESULTS_PREFIX)
        ) {
          replyWasClean = false;
          const spokenOutput = cleanModelOutput(searchToolBody);
          const directNoResults = spokenOutput;
          setStreamingHasThinkTag(false);
          setStreamingThinkClosed(true);
          setStreamingThinking([]);
          setStreamingResponse(directNoResults);
          pushMessage(createAssistantMessage(directNoResults, null), requestConversationId);
          if (voiceEnabled) {
            await speak(spokenOutput);
          }
          return;
        }

        const fullPrompt =
          intent === "tool" && toolResult?.startsWith("search.web:")
            ? buildWebAnswerMessages(cleaned, toolResult)
            : buildPrompt({
                tier: activeTier,
                // Ends with this question: nothing can be sent in this chat until it's answered.
                messages: useChatStore
                  .getState()
                  .messages.filter((m) => m.conversationId === requestConversationId),
                contextSnippets,
                contextLookupEmpty: intent === "context" && contextSnippets.length === 0,
                toolResult,
                // Light too: with an unrelated memory, LFM 2.5 VL 450M answered "What is the capital of
                // Canada?" with "You asked me to remember that the capital of Canada is Ottawa."
                memoriesAbout: modelForgets || activeTier === "lite" ? cleaned : undefined,
                photoCodes: photoCodes.length ? codesForModel(photoCodes) : undefined,
              });
        // Otherwise the answer can copy the wording of earlier replies.
        const promptMessages = imageUri
          ? photoQuestionPrompt(cleaned, fullPrompt)
          : intent === "context" && noteQuestionStandsAlone(cleaned)
            ? withoutHistory(fullPrompt)
            : fullPrompt;

        console.log("[OfflineMate] LLM generate start:", "intent=", intent, "promptMessages=", promptMessages.length);

        let reply: ReplyResult;
        let parsedOutput: { response: string; thinking: string; hasThinkTag: boolean; isClosed: boolean };
        let llmElapsedMsTotal = 0;
        let llmGeneratedAfterFirstBatch = "";
        try {
          const runGenerate = async (messagesForGenerate: ChatMessage[]): Promise<ReplyResult> => {
            // Stop was pressed while the model was loading or planning, or between two tries.
            if (ticket.stopped) return { text: "", end: "stopped" };
            let rawStreamedSoFar = "";
            const startedAt = Date.now();
            const sendsImage = turnSendsImage(messagesForGenerate);
            // Speed is measured from the first token batch, so reading the prompt (and an attached
            // image, which takes most of the time on a vision model) doesn't count as generation.
            let firstBatchAt = 0;
            let firstBatchLength = 0;
            const run = startReply({
              generate: (onText, signal) => llmEngine.generate(messagesForGenerate, onText, signal),
              interrupt: () => llmEngine.interrupt(),
              endedEarly: () => llmEngine.lastRunEndedEarly,
              firstTextMs: sendsImage ? FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS : FIRST_TEXT_TIMEOUT_MS,
              onText: (token) => {
                if (firstBatchAt === 0) {
                  firstBatchAt = Date.now();
                  firstBatchLength = token.length;
                }
                rawStreamedSoFar += token;
                const parsed = parseThinkTaggedContent(rawStreamedSoFar);
                setStreamingHasThinkTag(parsed.hasThinkTag);
                setStreamingThinkClosed(parsed.isClosed);
                setStreamingThinking(toThinkingLines(parsed.thinking));
                // When model uses <think>, only show response after </think> so thinking appears first.
                // Web answers are checked first, so a made-up number is never shown.
                if (webList) {
                  setStreamingResponse("Reading the results…");
                } else if (!parsed.hasThinkTag || parsed.isClosed) {
                  setStreamingResponse(stripControlCodes(parsed.response).trimStart());
                }
              },
            });
            activeReply = run;
            let ended: ReplyResult;
            try {
              ended = await run.result;
            } finally {
              if (activeReply === run) activeReply = null;
            }
            const result = ended.text;
            if (ended.end !== "done") {
              console.warn(`[OfflineMate] Reply ended early: ${ended.end}, len=${result.length}`);
            }
            if (ended.end === "stuck" && !result.trim()) {
              throw new Error(
                sendsImage
                  ? "The assistant couldn't start answering about this photo. Try asking again, or choose a smaller size in Settings."
                  : "The assistant couldn't start its reply. Try asking again. If this keeps happening, choose a smaller size in Settings.",
              );
            }
            const endedAt = Date.now();
            if (firstBatchAt > 0 && endedAt - firstBatchAt >= MIN_GENERATION_WINDOW_MS) {
              llmElapsedMsTotal += endedAt - firstBatchAt;
              llmGeneratedAfterFirstBatch += result.slice(firstBatchLength);
            } else {
              llmElapsedMsTotal += endedAt - startedAt;
              llmGeneratedAfterFirstBatch += result;
            }
            return ended;
          };

          reply = await runGenerate(promptMessages);
          if (
            (reply.end === "done" || reply.end === "repeating") &&
            repeatsEarlierReply(parseThinkTaggedContent(reply.text).response, promptMessages)
          ) {
            console.warn("[OfflineMate] Reply copied an earlier answer; asking again");
            const retry = await runGenerate(
              refersBack(cleaned) ? withPreviousQuestion(promptMessages) : withoutHistory(promptMessages),
            );
            if (retry.text.trim() || retry.end !== "done") reply = retry;
          }
          if ((reply.end === "stuck" || reply.end === "failed") && intent === "tool" && toolResult) {
            // The tool's own result is complete, so it's more useful than part of a summary of it.
            throw new Error(`Summary ended early: ${reply.end}`);
          }

          parsedOutput = parseThinkTaggedContent(reply.text);
          console.log(
            "[OfflineMate] LLM generate done:",
            "end=",
            reply.end,
            "rawLen=",
            reply.text.length,
            "intent=",
            intent,
            "thinkClosed=",
            parsedOutput.isClosed,
          );
        } catch (genErr) {
          if (intent === "tool" && toolResult) {
            const fallback = summarizeToolResult(toolResult) ?? toolResult.split("\n")[0]?.replace(/^[^:]+:\s*/, "").trim();
            if (fallback) {
              reply = { text: "", end: "done" };
              parsedOutput = { response: fallback, thinking: "", hasThinkTag: false, isClosed: true };
              console.log("[OfflineMate] Synthesis failed, using tool result:", (genErr as Error)?.message ?? "unknown");
            } else {
              throw genErr;
            }
          } else {
            throw genErr;
          }
        }
        const cleanedOutput = cleanModelOutput(parsedOutput.response.trimStart());
        const finalThinking = toThinkingLines(parsedOutput.thinking);
        const clipForLog = (s: string, max = 2000) =>
          s.length > max ? `${s.slice(0, max)}…` : s;
        // One string so adb/logcat shows the full line (multi-arg console.log can fragment).
        console.log(
          `[OfflineMate] LLM response (no think): len=${cleanedOutput.length} text=${JSON.stringify(clipForLog(cleanedOutput))}`,
        );
        if (intent === "tool" && toolResult) {
          console.log(
            "[OfflineMate] Tool reply: rawLen=",
            reply.text.length,
            "cleanedLen=",
            cleanedOutput.length,
            "cleanedPreview=",
            cleanedOutput.slice(0, 60),
          );
        }
        let finalOutput = cleanedOutput;
        if (webList && toolResult) {
          // With no text from the model, cleanedOutput is the tool's own result.
          const answer = reply.text.trim() ? checkedWebAnswer(cleanedOutput, cleaned, toolResult) : null;
          if (!answer) console.log("[OfflineMate] Web answer not used; showing the results");
          finalOutput = answer ?? webList;
        } else if (intent === "tool") {
          if (
            isPlannerLeak(cleanedOutput) ||
            parseToolActionDecision(cleanedOutput) !== null ||
            looksLikeAgenticDecisionLeak(cleanedOutput) ||
            looksLikeToolEcho(cleanedOutput)
          ) {
            // Tool messages are full sentences ("Reminder set for tomorrow at 9:00 AM: call the bank."), so show that.
            finalOutput =
              summarizeToolResult(toolResult) ??
              "Done. I executed your request, but the model returned planner JSON instead of a natural response.";
          } else if (!cleanedOutput || cleanedOutput.trim().length < 3) {
            const fallback = summarizeToolResult(toolResult);
            finalOutput =
              (fallback ?? (toolResult ? toolResult.split("\n")[0]?.replace(/^[^:]+:\s*/, "").trim() : "")) || "Done.";
            console.log("[OfflineMate] Tool: empty model output, using fallback:", (finalOutput ?? "").slice(0, 80));
          }
        } else if (claimsReminderChange(cleanedOutput)) {
          finalOutput = NO_REMINDER_CHANGED;
          console.log("[OfflineMate] Model claimed a reminder change without the tool:", cleanedOutput.slice(0, 80));
        } else if (claimsEventChange(cleanedOutput)) {
          finalOutput = NO_EVENT_CHANGED;
          console.log("[OfflineMate] Model claimed a calendar change without the tool:", cleanedOutput.slice(0, 80));
        } else if (claimsReminderDelete(cleanedOutput)) {
          finalOutput = NO_REMINDER_DELETED;
          console.log("[OfflineMate] Model claimed it deleted a reminder:", cleanedOutput.slice(0, 80));
        } else if (looksLikeAgenticDecisionLeak(cleanedOutput)) {
          finalOutput =
            "That reply was internal routing text, not an answer. For a reminder in about a minute, try: \"Remind me in 1 minute to get up.\"";
          console.log("[OfflineMate] Direct/context: stripped agentic decision leak from model output");
        }
        if (intent === "context" && contextSnippets.length > 0) {
          finalOutput = ragAnswerOrFallback(finalOutput, contextSnippets);
        }
        // Text the app put in its place (a tool's result or the note itself) is complete.
        const incomplete: IncompleteReason | undefined =
          reply.end === "done" || finalOutput !== cleanedOutput || !finalOutput.trim()
            ? undefined
            : reply.end === "stopped" || reply.end === "repeating"
              ? reply.end
              : "cut-off";
        if (reply.end !== "done") {
          replyWasClean = false;
          if (!finalOutput.trim()) {
            finalOutput =
              reply.end === "stopped"
                ? "Stopped before the answer started."
                : "The assistant stopped before it got to the answer. Please ask again.";
          }
        }
        if (!finalOutput.trim()) {
          replyWasClean = false;
          finalOutput =
            "I could not generate a reply from this model just now. Please try again, or switch to Qwen 3 1.7B in Settings.";
          console.warn("[OfflineMate] Empty direct/context output; using deterministic fallback copy");
        }
        // A stuck reply's time includes the wait for text that never came, so its speed would be wrong.
        const tokensPerSecond =
          reply.end === "stuck" ? null : estimateTokensPerSecond(llmGeneratedAfterFirstBatch, llmElapsedMsTotal);
        // Drop any speed line the model copied from older history; the real speed is stored on the message.
        const replyText = stripTokPerSecLines(finalOutput);
        setStreamingHasThinkTag(parsedOutput.hasThinkTag);
        setStreamingThinkClosed(parsedOutput.isClosed);
        setStreamingResponse(replyText);
        pushMessage(
          {
            ...createAssistantMessage(replyText, tokensPerSecond, replyLinks),
            thinking: finalThinking.length > 0 ? finalThinking : undefined,
            ...(incomplete ? { incomplete } : {}),
          },
          requestConversationId,
        );
        if (voiceEnabled) {
          console.log("[OfflineMate] Chat: voice on, speaking response");
          await speak(replyText);
        }
        console.log(
          `[OfflineMate] Assistant delivered: intent=${intent} finalLen=${replyText.length} tokPerSec=${tokensPerSecond?.toFixed(1) ?? "n/a"} text=${JSON.stringify(clipForLog(replyText))}`,
        );
      } catch (errorValue) {
        replyWasClean = false;
        const message = errorValue instanceof Error ? errorValue.message : "Unknown chat error";
        console.error("[OfflineMate] Chat error:", message, errorValue);
        setError(
          requestConversationId,
          message,
          errorValue instanceof ModelSetupError ? errorValue.tier : null,
          errorValue instanceof ModelSetupError ? errorValue.kind : null,
        );
      } finally {
        // Before `finish`, which starts the next chat's turn.
        setStreamingResponse("");
        setStreamingThinking([]);
        setStreamingHasThinkTag(false);
        setStreamingThinkClosed(false);
        replyQueue.finish(ticket);
        if (replyWasClean && !ticket.stopped) noteSuccessfulReply(() => useChatStore.getState().isLoading);
      }
    },
    [
      createConversation,
      pushMessage,
      setError,
      setStreamingResponse,
      setStreamingThinking,
      setStreamingHasThinkTag,
      setStreamingThinkClosed,
      setTier,
    ],
  );

  return {
    conversations,
    activeConversationId,
    messages,
    startNewConversation,
    selectConversation,
    deleteConversation,
    renameConversation,
    clearMessages,
    sendMessage,
    stopGeneration,
    streamingResponse,
    streamingThinking,
    streamingHasThinkTag,
    streamingThinkClosed,
    isLoading,
    isWaiting,
    error,
  };
}

