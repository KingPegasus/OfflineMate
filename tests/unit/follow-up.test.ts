import { describe, expect, it, vi } from "vitest";
import { cleanModelOutput, stripControlCodes } from "@/ai/output-guard";
import { refersBack, withPreviousQuestion } from "@/ai/repeat-guard";
import { canReplyWhenNothingFound, replyWhenNothingFound, unclearFollowUpReply } from "@/context/saved-reply";
import type { ChatMessage } from "@/types/assistant";

vi.mock("@/db/database", () => ({ getDb: () => ({ getAllSync: () => [] }) }));

const message = (role: ChatMessage["role"], content: string): ChatMessage => ({ id: content, role, content, createdAt: 0 });

describe("follow-up questions", () => {
  it("keep what they refer to when asked again", () => {
    const prompt = [
      message("system", "Be concise."),
      message("user", "What did I save about the dentist?"),
      message("assistant", "Friday at 3 PM."),
      message("user", "What should I bring to it?"),
    ];
    expect(refersBack("What should I bring to it?")).toBe(true);
    const retry = withPreviousQuestion(prompt);
    expect(retry.slice(0, 3)).toEqual(prompt.slice(0, 3));
    expect(retry[3].content).toContain("What did I save about the dentist?");
    expect(retry[3].content).toMatch(/What should I bring to it\?$/);
  });

  it("don't make up another saved note", () => {
    const question = "What else did I save about it?";
    expect(canReplyWhenNothingFound(question)).toBe(true);
    expect(replyWhenNothingFound(question, ["my locker code is 4471"])).toEqual({
      text: "I couldn't find another saved note about that. Try asking with a word from the note.",
      found: false,
    });
  });

  it("don't search for \"else\" on Light", () => {
    expect(unclearFollowUpReply("What else did I save about it?")).toContain("another saved note");
    expect(unclearFollowUpReply("What else did I save about rent?")).toBeNull();
    expect(unclearFollowUpReply("What did I save about rent?")).toBeNull();
  });

  it("still search for a word in the question", () => {
    expect(replyWhenNothingFound("What else did I save about rent?", [])?.text).toBe(
      'I couldn\'t find a saved note that mentions "rent".',
    );
  });

  it.each([
    "Did I note anything in this chat?",
    "Did I save anything this week?",
    "Did I save anything today?",
    "What did I save first?",
    "Did I save my last meeting?",
  ])("leaves to the model: %s", (question) => expect(canReplyWhenNothingFound(question)).toBe(false));
});

describe("model control codes", () => {
  it("are removed from the start and end of a reply", () => {
    expect(stripControlCodes("<|endoftext|><|startoftext|>Hello")).toBe("Hello");
    expect(cleanModelOutput("<|startoftext|>\nHello <|im_end|>")).toBe("Hello");
  });

  it("are kept when they're part of an answer", () => {
    const text = "GPT-2 uses <|endoftext|> between documents.";
    expect(cleanModelOutput(text)).toBe(text);
  });
});
