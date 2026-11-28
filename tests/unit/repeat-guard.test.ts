import { describe, expect, it } from "vitest";
import { repeatsEarlierReply, withoutHistory } from "@/ai/repeat-guard";
import type { ChatMessage } from "@/types/assistant";

const SLEEP_TIP =
  "A good tip for sleeping better is to create a relaxing environment. This can include using soft lighting.";

function msg(role: ChatMessage["role"], content: string, id = Math.random().toString()): ChatMessage {
  return { id, role, content, createdAt: 0 };
}

const prompt = [
  msg("system", "You are OfflineMate.", "system"),
  msg("user", "Give me a tip for sleeping better"),
  msg("assistant", SLEEP_TIP),
  msg("user", "Say hello in French", "last"),
];

describe("repeatsEarlierReply", () => {
  it("spots a copy of the previous answer to a different question", () => {
    expect(repeatsEarlierReply(SLEEP_TIP, prompt)).toBe(true);
  });

  it("ignores case, punctuation and spacing", () => {
    expect(repeatsEarlierReply(`  ${SLEEP_TIP.toUpperCase().replace(/\./g, "!")}`, prompt)).toBe(true);
  });

  it("spots a copy that was cut short", () => {
    expect(repeatsEarlierReply(SLEEP_TIP.slice(0, 90), prompt)).toBe(true);
  });

  it("accepts a new answer", () => {
    expect(repeatsEarlierReply("Bonjour! That's how you say hello in French.", prompt)).toBe(false);
  });

  it("accepts short replies that happen to match", () => {
    const p = [msg("user", "Thanks"), msg("assistant", "You're welcome!"), msg("user", "Thanks again")];
    expect(repeatsEarlierReply("You're welcome!", p)).toBe(false);
  });

  it("accepts the same answer when the same question is asked again", () => {
    const p = [...prompt.slice(0, 3), msg("user", "give me a tip for sleeping better!")];
    expect(repeatsEarlierReply(SLEEP_TIP, p)).toBe(false);
  });
});

describe("withoutHistory", () => {
  it("keeps only the system message and the latest question", () => {
    expect(withoutHistory(prompt).map((m) => m.id)).toEqual(["system", "last"]);
  });
});
