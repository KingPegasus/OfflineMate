import { describe, expect, it, vi } from "vitest";
import { recallFromMemories, rememberConfirmation, rememberedText } from "@/context/remember";

// Recall shares its keyword rules with the notes search, which opens the database.
vi.mock("@/db/database", () => ({ getDb: () => ({}) }));

describe("remember messages", () => {
  it("takes the memory from the message", () => {
    expect(rememberedText("Remember my locker code is 42")).toBe("my locker code is 42");
    expect(rememberedText("remember that I parked on level 3.")).toBe("I parked on level 3");
    expect(rememberedText("What do you remember?")).toBeNull();
    expect(rememberedText("remember")).toBeNull();
  });

  it("confirms in the second person", () => {
    expect(rememberConfirmation("my locker code is 42")).toBe("Got it. I'll remember that your locker code is 42.");
    expect(rememberConfirmation("I parked on level 3")).toBe("Got it. I'll remember that you parked on level 3.");
  });
});

describe("recalling a memory (Light)", () => {
  const memories = ["my locker code is 42", "I parked on level 3", "my wifi password is on the fridge"];
  it("answers from the memory that has every keyword", () => {
    expect(recallFromMemories("What's my locker code?", memories)).toBe("You asked me to remember that your locker code is 42.");
    const parked = "You asked me to remember that you parked on level 3.";
    expect(recallFromMemories("Where did I park?", memories)).toBe(parked);
    expect(recallFromMemories("Which level did I park on?", memories)).toBe(parked);
  });
  it("matches whole words only", () => {
    expect(recallFromMemories("Where is my car?", ["my card is in the drawer"])).toBeNull();
  });
  it("doesn't answer general questions with a memory", () => {
    expect(recallFromMemories("What is wifi?", memories)).toBeNull();
    expect(recallFromMemories("What's my wifi password?", memories)).toBe(
      "You asked me to remember that your wifi password is on the fridge.",
    );
  });
  it("says a memory saved several times once", () => {
    expect(recallFromMemories("What's my locker code?", ["my locker code is 42", "My locker code is 42"])).toMatch(
      /^You asked me to remember that your locker code is 42\.$/,
    );
  });
  it("leaves other messages to the model", () => {
    expect(recallFromMemories("Tell me about lockers", memories)).toBeNull(); // not a question
    expect(recallFromMemories("What's the capital of France?", memories)).toBeNull();
    expect(recallFromMemories("What's my locker code?", [])).toBeNull();
  });
});
