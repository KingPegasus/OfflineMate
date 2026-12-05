import { afterEach, describe, expect, it, vi } from "vitest";
import { planWithoutModel, plannerToolInfo } from "@/ai/agent-planner";
import { useSettingsStore } from "@/stores/settings-store";
import { selectToolFromInput } from "@/tools/tool-registry";

// The registry imports every tool; stub their native modules.
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-notifications", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-alarm", () => ({}));
vi.mock("@/native/ios-alarms", () => ({}));
vi.mock("@/db/database", () => ({ getDb: () => ({}) }));
vi.mock("@/context/context-indexer", () => ({ indexNoteForRetrieval: vi.fn() }));

const toolFor = (prompt: string) => planWithoutModel(prompt)?.[0]?.toolName ?? null;

// Chat waited 20 seconds for the planner before every tool request on the emulator (0.14.0 and 0.15.0). A
// message that clearly asks for one tool now skips it and gets what a timed-out plan gave: that tool, reading
// the whole message.
describe("planning without the model", () => {
  afterEach(() => useSettingsStore.setState({ webSearchEnabled: false }));

  it.each([
    ["Remind me at 9 to call the bank", "reminders.set"],
    ["Remind me in 20 minutes to stretch", "reminders.set"],
    ["Wake me up at 7am", "alarms.set"],
    ["Set an alarm for 6:30", "alarms.set"],
    ["What's on my calendar tomorrow?", "calendar.getEvents"],
    ["Add dentist appointment Friday at 3pm", "calendar.createEvent"],
    ["Add a note to pick up bread", "notes.create"],
    ["What's Sarah's number?", "contacts.search"],
    ["What's the weather in London tomorrow?", "weather.current"],
  ])("%s → %s, as the keyword match picks", (prompt, tool) => {
    expect(toolFor(prompt)).toBe(tool);
    expect(selectToolFromInput(prompt)?.name).toBe(tool);
    expect(planWithoutModel(prompt)).toEqual([
      { id: "1", description: `Execute ${tool}`, toolName: tool, args: { query: prompt, text: prompt } },
    ]);
  });

  it("searches the web without planning only while web search is on", () => {
    const prompt = "Search the web for the population of Iceland";
    useSettingsStore.setState({ webSearchEnabled: true });
    expect(toolFor(prompt)).toBe("search.web");
    useSettingsStore.setState({ webSearchEnabled: false });
    expect(toolFor(prompt)).not.toBe("search.web");
  });

  it.each([
    "Set an alarm for 7 and add a note to buy milk",
    "Add a note to call mom, then remind me at 5",
    "Remind me at 6 to cook. Also add a note about the recipe",
    "Remind me at 5 p.m. to call the bank",
    "Add a note to buy milk & eggs",
    "Set an alarm for 7; remind me at 8",
  ])("leaves a message that may hold two requests to the planner: %s", (prompt) => {
    expect(planWithoutModel(prompt)).toBeNull();
  });

  it("uses the tool that scores highest, which a plan's first step would be changed to anyway", () => {
    // "call" also matches Contacts, but the reminder's keywords score higher.
    expect(toolFor("Remind me at 9 to call the bank")).toBe("reminders.set");
    expect(toolFor("Schedule a meeting with Ali on Monday at 10")).toBe("calendar.createEvent");
  });

  it("leaves a tie, or a message no tool matches, to the planner", () => {
    expect(planWithoutModel("Tell me a joke")).toBeNull();
    expect(planWithoutModel("Set a reminder to check my calendar")).toBeNull(); // reminder and calendar score 8
  });
});

describe("planner prompt", () => {
  it("lists the tools as compact JSON, without empty params or implementation details", () => {
    useSettingsStore.setState({ webSearchEnabled: true });
    const info = plannerToolInfo();
    useSettingsStore.setState({ webSearchEnabled: false });
    expect(info).not.toContain("\n");
    expect(info).not.toContain('"params":{}');
    expect(info).not.toMatch(/SQLite|AlarmKit|AlarmClock/);
    const tools = JSON.parse(info) as { name: string; description: string; params?: object }[];
    expect(tools).toHaveLength(9);
    expect(tools.find((t) => t.name === "contacts.search")).toMatchObject({ params: { required: ["query"] } });
    // It was about 2,100 characters with the instructions, indented; the emulator reads about 80 a second.
    expect(info.length).toBeLessThan(1300);
  });
});
