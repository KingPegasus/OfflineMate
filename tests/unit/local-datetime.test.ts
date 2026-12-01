import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routeIntent } from "@/ai/intent-router";
import { buildLocalDateTimeAnswer } from "@/utils/local-datetime";
import { runWebSearchPipeline } from "@/tools/web-search-pipeline";

// Curly apostrophes as an iPhone keyboard types them (U+2019).
const CURLY_DATE = "What is today’s date?";
const CURLY_TIME = "What’s the time?";

beforeEach(() => {
  // Thu 12 Nov 2026, 01:45 local time.
  vi.useFakeTimers({ now: new Date(2026, 10, 12, 1, 45, 0), toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("buildLocalDateTimeAnswer", () => {
  it("answers the date with a straight or curly apostrophe", () => {
    for (const q of ["What is today's date?", CURLY_DATE]) {
      expect(routeIntent(q)).toBe("datetime");
      expect(buildLocalDateTimeAnswer(q)).toMatch(/^Today is Thursday, November 12, 2026 \(/);
    }
  });

  it("answers the time with a curly apostrophe", () => {
    expect(routeIntent(CURLY_TIME)).toBe("datetime");
    expect(buildLocalDateTimeAnswer(CURLY_TIME)).toMatch(/^The current time is /);
  });

  it("answers 'what time is it' from the phone's clock, never the model", () => {
    for (const q of [
      "What time is it?",
      "what time is it",
      "What time is it right now?",
      "What time is it, please?",
      "Hey, what time is it?",
      "Can you tell me what time it is?",
      "Do you know what time it is?",
      "Hi! What time is it?",
      "Hello, what time is it?",
      "And what time is it?",
      "What time is it? Thanks",
    ]) {
      expect(routeIntent(q), q).toBe("datetime");
      expect(buildLocalDateTimeAnswer(q), q).toMatch(/^The current time is /);
    }
  });

  it("never gives this phone's time for another place or a different question", () => {
    for (const q of [
      "What time is it in Tokyo?",
      "What time is it in New York right now?",
      "What time is it now in London?",
      "How do you say what time is it?",
      "What time is it going to rain?",
      "What time is it best to exercise?",
    ]) {
      expect(routeIntent(q), q).not.toBe("datetime");
      expect(buildLocalDateTimeAnswer(q), q).toBeNull();
    }
  });

  it("returns null for other questions", () => {
    expect(buildLocalDateTimeAnswer("How is today’s weather?")).toBeNull();
  });
});

describe("web search date shortcut", () => {
  it("answers 'what time is it' locally, without searching", async () => {
    const result = await runWebSearchPipeline({ query: "What time is it?" });
    expect(result.payload).toMatchObject({ source: "local_datetime" });
  });

  it("answers a curly-apostrophe date question locally, without searching", async () => {
    const result = await runWebSearchPipeline({ query: CURLY_DATE });
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/^Today is Thursday, November 12, 2026 \(/);
    expect(result.payload).toMatchObject({ source: "local_datetime" });
  });
});
