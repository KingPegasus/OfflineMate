import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FIRST_TEXT_TIMEOUT_MS,
  FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS,
  NEXT_TEXT_TIMEOUT_MS,
  startReply,
  STOP_TIMEOUT_MS,
} from "@/ai/reply-run";

/** A stand-in for the model that writes, finishes or fails only when told to. */
function fakeReply(firstTextMs = FIRST_TEXT_TIMEOUT_MS) {
  let write: (text: string) => void = () => {};
  let finish: (text: string) => void = () => {};
  let fail: (error: Error) => void = () => {};
  let signal!: AbortSignal;
  const interrupt = vi.fn();
  const onText = vi.fn();
  const endedEarly = vi.fn((): "stopped" | "repeating" | null => null);
  const run = startReply({
    generate: (onPiece, abortSignal) => {
      write = onPiece;
      signal = abortSignal;
      return new Promise<string>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
    },
    interrupt,
    endedEarly,
    firstTextMs,
    onText,
  });
  return {
    run,
    signal,
    interrupt,
    onText,
    endedEarly,
    write: (text: string) => write(text),
    finish: (text: string) => finish(text),
    fail: (error: Error) => fail(error),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("slow replies", () => {
  it("lets a reply that's still being written run for as long as it needs", async () => {
    const reply = fakeReply();
    // 20 minutes, with the text arriving just in time each time.
    let text = "";
    for (let i = 0; i < 20; i++) {
      reply.write("word ");
      text += "word ";
      await vi.advanceTimersByTimeAsync(NEXT_TEXT_TIMEOUT_MS - 1);
    }
    expect(reply.interrupt).not.toHaveBeenCalled();
    reply.finish(text);
    await expect(reply.run.result).resolves.toEqual({ text, end: "done" });
  });

  it("waits longer for the first words than for the next ones, and longest with a photo", async () => {
    expect(FIRST_TEXT_TIMEOUT_MS).toBeGreaterThan(NEXT_TEXT_TIMEOUT_MS);
    expect(FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS).toBeGreaterThan(FIRST_TEXT_TIMEOUT_MS);
    const reply = fakeReply(FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(FIRST_TEXT_WITH_PHOTO_TIMEOUT_MS - 1);
    expect(reply.interrupt).not.toHaveBeenCalled();
    reply.finish("A cat.");
    await expect(reply.run.result).resolves.toEqual({ text: "A cat.", end: "done" });
  });

  it("leaves no timer running afterwards", async () => {
    const reply = fakeReply();
    reply.write("Hi");
    reply.finish("Hi");
    await reply.run.result;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("stuck replies", () => {
  it("keeps what was written, and stops the model", async () => {
    const reply = fakeReply();
    reply.write("Once upon a time");
    await vi.advanceTimersByTimeAsync(NEXT_TEXT_TIMEOUT_MS);
    await expect(reply.run.result).resolves.toEqual({ text: "Once upon a time", end: "stuck" });
    expect(reply.interrupt).toHaveBeenCalledOnce();
    expect(reply.signal.aborted).toBe(true);
  });

  it("stops waiting when nothing is ever written, even if the model never returns", async () => {
    const reply = fakeReply();
    await vi.advanceTimersByTimeAsync(FIRST_TEXT_TIMEOUT_MS);
    await expect(reply.run.result).resolves.toEqual({ text: "", end: "stuck" });
  });

  it("ignores text that arrives late, so it can't appear in the next reply", async () => {
    const reply = fakeReply();
    reply.write("First");
    await vi.advanceTimersByTimeAsync(NEXT_TEXT_TIMEOUT_MS);
    reply.write(" late");
    reply.finish("First late");
    await expect(reply.run.result).resolves.toEqual({ text: "First", end: "stuck" });
    expect(reply.onText.mock.calls).toEqual([["First"]]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("stopped replies", () => {
  it("keeps what the model returns after Stop", async () => {
    const reply = fakeReply();
    reply.write("Part of");
    reply.run.stop();
    expect(reply.interrupt).toHaveBeenCalledOnce();
    reply.finish("Part of it");
    await expect(reply.run.result).resolves.toEqual({ text: "Part of it", end: "stopped" });
  });

  it("stops soon even if the model keeps writing and never returns", async () => {
    const reply = fakeReply();
    reply.write("Part");
    reply.run.stop();
    reply.run.stop();
    await vi.advanceTimersByTimeAsync(STOP_TIMEOUT_MS - 1);
    reply.write(" of it");
    await vi.advanceTimersByTimeAsync(1);
    await expect(reply.run.result).resolves.toEqual({ text: "Part of it", end: "stopped" });
  });

  it("stops a reply that hasn't started yet", async () => {
    const reply = fakeReply();
    reply.run.stop();
    expect(reply.signal.aborted).toBe(true);
    reply.fail(new Error("Reply cancelled before it started"));
    await expect(reply.run.result).resolves.toEqual({ text: "", end: "stopped" });
  });

  it("counts as stopped when the model was stopped another way, such as by switching models", async () => {
    const reply = fakeReply();
    reply.write("Part");
    reply.endedEarly.mockReturnValue("stopped");
    reply.finish("Part");
    await expect(reply.run.result).resolves.toEqual({ text: "Part", end: "stopped" });
  });

  // Found testing 0.15.0: a looping story ended with "maps showing where" and looked finished.
  it("says when the model was stopped for repeating itself, unless Stop was pressed", async () => {
    const looping = fakeReply();
    looping.endedEarly.mockReturnValue("repeating");
    looping.finish("maps showing where");
    await expect(looping.run.result).resolves.toEqual({ text: "maps showing where", end: "repeating" });

    const stopped = fakeReply();
    stopped.run.stop();
    stopped.endedEarly.mockReturnValue("repeating");
    stopped.finish("Part");
    await expect(stopped.run.result).resolves.toEqual({ text: "Part", end: "stopped" });
  });

  it("does nothing after the reply has finished", async () => {
    const reply = fakeReply();
    reply.finish("Done.");
    await reply.run.result;
    reply.run.stop();
    expect(reply.interrupt).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("failed replies", () => {
  it("keeps what was written before the error", async () => {
    const reply = fakeReply();
    reply.write("Part");
    reply.fail(new Error("Model unloaded"));
    await expect(reply.run.result).resolves.toEqual({ text: "Part", end: "failed" });
  });

  it("passes on an error before any text", async () => {
    const reply = fakeReply();
    reply.fail(new Error("Model unloaded"));
    await expect(reply.run.result).rejects.toThrow("Model unloaded");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Chat", () => {
  const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const hook = read("src/hooks/useLLMChat.ts");

  it("has no limit for a whole reply, and saves why one ended early", () => {
    expect(hook).not.toMatch(/REPLY_TIMEOUT_MS|taking too long to respond/);
    expect(hook).toContain("...(incomplete ? { incomplete } : {})");
    expect(read("app/(tabs)/chat.tsx")).toContain("incomplete={m.incomplete}");
    expect(read("src/components/ChatBubble.tsx")).toContain("{INCOMPLETE_NOTES[incomplete]}");
  });

  it("doesn't write the reply again after it was stopped", () => {
    expect(hook).toMatch(/reply\.end === "done" && !reply\.text\.trim\(\) && activeModelSpec/);
    expect(hook).toMatch(/\(reply\.end === "done" \|\| reply\.end === "repeating"\) &&\s*repeatsEarlierReply\(/);
    expect(hook).toContain('if (stoppedByUserRef.current) return { text: "", end: "stopped" };');
  });

  it("cancels planning and search steps that time out, so they can't start later", () => {
    expect(hook).toContain("generateWithMaxTokens(m, 150, undefined, searchAbort.signal)");
    expect(hook).toMatch(/searchAbort\.abort\(\);\s*llmEngine\.interrupt\(\);/);
    expect(hook).toContain("llmEngine.generate(plannerMessages, undefined, planAbort.signal)");
    expect(hook).toMatch(/planAbort\.abort\(\);\s*llmEngine\.interrupt\(\);/);
  });
});
