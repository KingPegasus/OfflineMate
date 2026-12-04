import { describe, expect, it, vi } from "vitest";
import { containsKeyword, selectToolFromInput } from "@/tools/tool-registry";

// The registry imports every tool; stub their native modules.
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-notifications", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-alarm", () => ({}));
vi.mock("@/native/ios-alarms", () => ({}));
vi.mock("@/db/database", () => ({ getDb: () => ({}) }));
vi.mock("@/context/context-indexer", () => ({ indexNoteForRetrieval: vi.fn() }));

// Found testing 0.15.0 on a Samsung S23 (Smartest): a trip question mentioning "my parents, who are in their
// seventies" picked calendar.getEvents, because "event" was found inside "seventies", and asked for calendar access.
describe("tool keywords match whole words", () => {
  it("doesn't find a keyword inside another word", () => {
    expect(containsKeyword("my parents, who are in their seventies", "event")).toBe(false);
    expect(containsKeyword("i want to prevent that", "event")).toBe(false);
    expect(containsKeyword("my headphones are broken", "phone")).toBe(false);
    expect(containsKeyword("i can't recall it", "call")).toBe(false);
  });

  it("still finds the word, its plain endings and punctuation keywords", () => {
    expect(containsKeyword("any events today?", "event")).toBe(true);
    expect(containsKeyword("what's scheduled for friday", "schedule")).toBe(true);
    expect(containsKeyword("calling mom", "call")).toBe(true);
    expect(containsKeyword("what's mom's number", "'s number")).toBe(true);
    expect(containsKeyword("set an alarm for 7", "set an alarm")).toBe(true);
  });

  it("the trip question picks no tool", () => {
    const trip =
      "I am planning a three day trip to Lisbon in March with my parents, who are in their seventies and cannot walk long distances.";
    expect(selectToolFromInput(trip)?.name).toBeUndefined();
    expect(selectToolFromInput("What's on my calendar today?")?.name).toBe("calendar.getEvents");
  });
});
