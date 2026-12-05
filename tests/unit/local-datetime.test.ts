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

  it("gives the time in other places, never this phone's time", () => {
    vi.setSystemTime(new Date("2026-12-01T21:24:00Z"));
    for (const [q, expected] of [
      ["What time is it in Tokyo?", /^In Tokyo, it's Wednesday.* 6:24/],
      ["What's the time in New York right now?", /^In New York, it's Tuesday.* 4:24/],
      ["What time is it now in London?", /^In London, it's Tuesday.* 9:24/],
      ["Hi! What’s the current time in the UK?", /^In UK, it's Tuesday.* 9:24/],
      ["What time is it in São Paulo?", /^In Sao Paulo, it's Tuesday.* 6:24/],
      ["What time is it in Australia?", /^Australia has more than one time zone/],
      ["What time is it in Narnia?", /^I don't know the time zone for Narnia/],
      ["What time is it in constructor?", /^I don't know the time zone for Constructor/],
    ] as const) {
      expect(routeIntent(q), q).toBe("datetime");
      expect(buildLocalDateTimeAnswer(q), q).toMatch(expected);
    }
  });

  it("uses a time zone that exists for every place", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/utils/place-time.ts", "utf8");
    const zones = [...new Set([...source.matchAll(/"((?:Africa|America|Asia|Atlantic|Australia|Europe|Pacific)\/[^"]+)"/g)].map((m) => m[1]))];
    expect(zones.length).toBeGreaterThan(60);
    for (const zone of zones) expect(() => new Intl.DateTimeFormat("en", { timeZone: zone }), zone).not.toThrow();
  });

  it("gives this phone's time at home, at work or here", () => {
    for (const q of ["What's the time at home?", "What is the time at work?", "What's the time in here?"]) {
      expect(buildLocalDateTimeAnswer(q), q).toMatch(/^The current time is /);
    }
  });

  it("doesn't treat other words as places", () => {
    for (const q of ["What time is it in the morning?", "What time is it in my car?", "What time is it in military time?"]) {
      expect(buildLocalDateTimeAnswer(q), q).toBeNull();
    }
  });

  it("never gives this phone's time for a different question", () => {
    for (const q of [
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
