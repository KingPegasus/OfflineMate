import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReplyQueue } from "@/ai/reply-queue";
import { useChatStore } from "@/stores/chat-store";

function newQueue() {
  const onChange = vi.fn();
  const queue = new ReplyQueue(onChange);
  return { queue, order: () => onChange.mock.lastCall?.[0] ?? [] };
}

/** Whether a ticket's turn has been decided yet. */
async function turnOf(ticket: { turn: Promise<boolean> } | null) {
  return Promise.race([ticket!.turn, Promise.resolve().then(() => Promise.resolve("waiting"))]);
}

describe("ReplyQueue", () => {
  it("answers one chat at a time, in the order they were sent", async () => {
    const { queue, order } = newQueue();
    const a = queue.join("a")!;
    const b = queue.join("b")!;
    const c = queue.join("c")!;
    expect(order()).toEqual(["a", "b", "c"]);
    expect(await turnOf(a)).toBe(true);
    expect(await turnOf(b)).toBe("waiting");

    queue.finish(a);
    expect(await b.turn).toBe(true);
    expect(await turnOf(c)).toBe("waiting");
    queue.finish(b);
    expect(await c.turn).toBe(true);
    queue.finish(c);
    expect(order()).toEqual([]);
  });

  it("allows one question per chat, and another after it's finished", () => {
    const { queue } = newQueue();
    const first = queue.join("a")!;
    expect(queue.join("a")).toBeNull();
    queue.finish(first);
    expect(queue.join("a")).not.toBeNull();
  });

  it("stops only the chat being answered, and keeps its turn until it has finished", async () => {
    const { queue, order } = newQueue();
    const a = queue.join("a")!;
    const b = queue.join("b")!;
    const onStop = vi.fn();
    a.onStop = onStop;
    queue.stop("a");
    queue.stop("a");
    expect(onStop).toHaveBeenCalledOnce();
    expect(a.stopped).toBe(true);
    expect(b.stopped).toBe(false);
    // The model may still be stopping, so the next chat can't start yet.
    expect(order()).toEqual(["a", "b"]);
    expect(await turnOf(b)).toBe("waiting");
    queue.finish(a);
    expect(await b.turn).toBe(true);
  });

  it("takes a waiting chat out of the queue without stopping the reply being written", async () => {
    const { queue, order } = newQueue();
    const a = queue.join("a")!;
    const b = queue.join("b")!;
    const c = queue.join("c")!;
    const onStop = vi.fn();
    a.onStop = onStop;
    queue.stop("b");
    expect(await b.turn).toBe(false);
    expect(onStop).not.toHaveBeenCalled();
    expect(order()).toEqual(["a", "c"]);
    queue.finish(a);
    expect(await c.turn).toBe(true);
  });

  it("ignores a chat that isn't in the queue, and finishing twice", async () => {
    const { queue, order } = newQueue();
    queue.stop("nobody");
    const a = queue.join("a")!;
    const b = queue.join("b")!;
    const c = queue.join("c")!;
    queue.finish(a);
    queue.finish(a);
    expect(await b.turn).toBe(true);
    expect(await turnOf(c)).toBe("waiting");
    expect(order()).toEqual(["b", "c"]);
  });
});

describe("chat store", () => {
  const store = () => useChatStore.getState();

  beforeEach(() => {
    store().clearAllConversations();
    store().setReplyQueue([]);
    store().setStreamingResponse("");
  });

  // Reported with 0.14.0: ask about a photo, open a new chat, and the reply appeared there.
  it("keeps a reply with its own chat when another chat is opened", () => {
    const photoChat = store().createConversation("photo");
    store().setReplyQueue([photoChat]);
    store().setStreamingResponse("This is a café menu");

    const newChat = store().createConversation("New chat");
    expect(store().activeConversationId).toBe(newChat);
    expect(store().replyQueue).toEqual([photoChat]);
    // It's still there for the photo chat. Chat hides it in the others.
    expect(store().streamingResponse).toBe("This is a café menu");
    store().selectConversation(photoChat);
    expect(store().streamingResponse).toBe("This is a café menu");
  });

  it("doesn't clear another chat's reply when a chat is deleted", () => {
    const a = store().createConversation("a");
    const b = store().createConversation("b");
    store().setReplyQueue([a]);
    store().setStreamingResponse("Writing…");
    store().deleteConversation(b);
    expect(store().streamingResponse).toBe("Writing…");
  });

  it("keeps each error with its own chat, and removes it with the chat", () => {
    const a = store().createConversation("a");
    const b = store().createConversation("b");
    store().setError(a, "It went wrong", "lite", "not-downloaded");
    store().setError(b, null);
    expect(store().errors).toEqual({ [a]: { message: "It went wrong", tier: "lite", kind: "not-downloaded" } });
    store().setError(b, "Something else");
    store().setError(a, null);
    expect(Object.keys(store().errors)).toEqual([b]);
    store().deleteConversation(b);
    expect(store().errors).toEqual({});
  });

  it("is loading while any chat is being answered or waiting", () => {
    store().setReplyQueue(["a", "b"]);
    expect(store().isLoading).toBe(true);
    store().setReplyQueue([]);
    expect(store().isLoading).toBe(false);
  });
});

describe("Chat", () => {
  const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const hook = read("src/hooks/useLLMChat.ts");

  it("shows a reply only in the chat being answered", () => {
    for (const field of ["streamingResponse", "streamingThinking"]) {
      expect(hook).toContain(`useChatStore((s) => (isAnswering(s) ? s.${field} : `);
    }
    expect(hook).toContain("isAnswering(s) && s.streamingHasThinkTag");
    expect(hook).toContain("isAnswering(s) && s.streamingThinkClosed");
    expect(hook).toContain("s.replyQueue[0] === s.activeConversationId");
  });

  it("uses that chat's own messages and the settings from when its turn starts", () => {
    expect(hook).toContain(".messages.filter((m) => m.conversationId === requestConversationId)");
    expect(hook).toMatch(/await ticket\.turn[\s\S]*useSettingsStore\.getState\(\);/);
  });

  it("can't leave the queue stuck", () => {
    // Anything that can fail happens before joining, and everything after it is in try/finally.
    expect(hook.indexOf("saveImportantMemory(memory);")).toBeLessThan(hook.indexOf("replyQueue.join("));
    expect(hook).toMatch(/setStreamingThinkClosed\(false\);\s*replyQueue\.finish\(ticket\);/);
  });

  it("stops the reply of a deleted chat", () => {
    expect(hook).toMatch(/if \(!conversations\.some\(\(c\) => c\.id === id\)\) replyQueue\.stop\(id\);/);
  });
});
