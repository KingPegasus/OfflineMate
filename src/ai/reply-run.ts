/**
 * How long Chat waits for a reply's first words. The model reads the whole chat first, and any reply
 * before it has to finish stopping.
 */
export const FIRST_TEXT_TIMEOUT_MS = 180_000;
/** The same, when a photo is sent. Reading it can take more than a minute on a phone. */
export const FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS = 240_000;
/**
 * The longest gap between pieces of text once the reply has started. Text arrives about 10 tokens at a
 * time, so even 1 token a second is well within this. Until 0.15.0 the limit was 90 seconds for the
 * whole reply, which cut off long replies that were still being written.
 */
export const NEXT_TEXT_TIMEOUT_MS = 60_000;
/** After Stop, how long to wait for the model to return what it wrote before using the text so far. */
export const STOP_TIMEOUT_MS = 10_000;

/**
 * - `done`: the model finished.
 * - `stopped`: Stop was pressed, or the model was stopped (another model was chosen, or the app was left).
 * - `repeating`: the model was stopped because it kept repeating itself.
 * - `stuck`: no new text arrived in time.
 * - `failed`: an error, after some text had been written.
 */
export type ReplyEnd = "done" | "stopped" | "repeating" | "stuck" | "failed";

export interface ReplyResult {
  /** Everything written, which is only part of the reply unless `end` is `done`. */
  text: string;
  end: ReplyEnd;
}

interface ReplyRunOptions {
  /** Starts the reply. If `signal` is aborted before the model starts, it must not start. */
  generate: (onText: (text: string) => void, signal: AbortSignal) => Promise<string>;
  /** Tells the model to stop. It may take a while, and the engine waits for it before the next reply. */
  interrupt: () => void;
  /** Why the model was told to end early (null if it wasn't), checked when it returns. */
  endedEarly: () => "stopped" | "repeating" | null;
  firstTextMs: number;
  /** Called with each new piece of text, never after the result is returned. */
  onText?: (text: string) => void;
}

/**
 * Writes one reply. The time limit is how long it goes without new text, not how long it takes, so a
 * reply that's still being written is never cut off. `result` always settles, even if the model never
 * returns, and keeps whatever was written. It rejects only for an error before any text.
 */
export function startReply(options: ReplyRunOptions): { result: Promise<ReplyResult>; stop: () => void } {
  const abort = new AbortController();
  let text = "";
  let stopping = false;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolve!: (value: ReplyResult) => void;
  let reject!: (reason: unknown) => void;
  const result = new Promise<ReplyResult>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  const settle = () => {
    settled = true;
    clearTimeout(timer);
  };
  const finish = (end: ReplyEnd, finalText = text) => {
    if (settled) return;
    settle();
    resolve({ text: finalText, end });
  };
  const giveUpAfter = (ms: number, end: ReplyEnd) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      abort.abort();
      // Finish first, so text the model returns because of the interrupt can't change the result.
      finish(end);
      options.interrupt();
    }, ms);
  };

  giveUpAfter(options.firstTextMs, "stuck");
  options
    .generate((piece) => {
      if (settled) return;
      text += piece;
      // After Stop, text still arriving mustn't extend the wait.
      if (!stopping) giveUpAfter(NEXT_TEXT_TIMEOUT_MS, "stuck");
      options.onText?.(piece);
    }, abort.signal)
    .then(
      (full) => finish(stopping ? "stopped" : (options.endedEarly() ?? "done"), full || text),
      (error: unknown) => {
        if (settled) return;
        if (stopping) finish("stopped");
        else if (text.trim()) {
          console.warn("[OfflineMate] Reply failed partway; keeping what was written:", error);
          finish("failed");
        } else {
          settle();
          reject(error);
        }
      },
    );

  return {
    result,
    stop: () => {
      if (settled || stopping) return;
      stopping = true;
      // Also stops a reply that hasn't started because it's waiting for the previous one.
      abort.abort();
      giveUpAfter(STOP_TIMEOUT_MS, "stopped");
      options.interrupt();
    },
  };
}
