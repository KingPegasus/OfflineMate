import { afterEach, describe, expect, it, vi } from "vitest";
import { fallbackToolFor, planWithoutModel, plannerToolInfo } from "@/ai/agent-planner";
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

  // Found in review: the planner may answer without a tool, so a message that only mentions a tool's word must
  // still go to it. Before, "My alarm at 7am didn't ring, why?" would have set a 7:00 AM alarm.
  it.each([
    "My alarm at 7am didn't ring, why?",
    "What does the word alarm mean?",
    "I wrote a note to myself yesterday",
    "Is calling people at night rude",
    "What is a calendar year?",
  ])("leaves a message that only mentions a tool's word to the planner: %s", (prompt) => {
    expect(planWithoutModel(prompt)).toBeNull();
  });

  // Found in review and reproduced on the emulator: these skipped the planner and set an alarm ("Could not parse
  // alarm time…"). A command word must start the tool it matched, and how or why questions go to the planner.
  it.each([
    "Check if my alarm is set",
    "Make me a poem about my alarm clock",
    "Show me how to set an alarm",
    "Find out why my alarm did not ring",
    "How do I set an alarm on Android?",
    "Can you tell me how to set a reminder",
    "Why did my reminder not go off?",
    "What is the best calendar app?",
    "Explain how reminders work",
  ])("leaves '%s' to the planner", (prompt) => {
    expect(planWithoutModel(prompt)).toBeNull();
  });

  // The emulator's planner always times out, and the keyword fallback set an alarm for these too.
  it("doesn't use a tool when planning times out on a how or why question, or a command for something else", () => {
    for (const prompt of ["How do I set an alarm on Android?", "Check if my alarm is set", "Show me how to set an alarm"]) {
      expect(fallbackToolFor(prompt)).toBeUndefined();
    }
    expect(fallbackToolFor("Set an alarm for 7")?.name).toBe("alarms.set");
    // Found in the 0.15.0 scenario run: this set a real 7:00 AM alarm after the planner timed out.
    expect(fallbackToolFor("My alarm at 7am did not ring, why?")).toBeUndefined();
    expect(fallbackToolFor("When is my dentist appointment?")?.name).not.toBe("calendar.createEvent");
    expect(fallbackToolFor("Can you remind me at 5pm to call Ali?")?.name).toBe("reminders.set");
    expect(fallbackToolFor("Lunch with Ali tomorrow at 1pm")?.name).toBe(selectToolFromInput("Lunch with Ali tomorrow at 1pm")?.name);
  });

  it("still skips planning for commands that start the tool they match", () => {
    expect(toolFor("Set 7am alarm")).toBe("alarms.set");
    expect(toolFor("Create a reminder for 5pm to call Ali")).toBe("reminders.set");
    expect(toolFor("Make a note that the wifi code is on the fridge")).toBe("notes.create");
    expect(toolFor("Check my calendar for tomorrow")).toBe("calendar.getEvents");
    expect(toolFor("Add lunch with Sara tomorrow at 1pm")).toBe("calendar.createEvent");
    expect(toolFor("What is the phone number for Sarah?")).toBe("contacts.search");
    expect(toolFor("How's the weather in Paris?")).toBe("weather.current");
  });

  it("skips planning for commands, calendar questions and strong matches", () => {
    expect(toolFor("Can you remind me in 10 minutes to stretch")).toBe("reminders.set");
    expect(toolFor("Please call mom")).toBe("contacts.search");
    expect(toolFor("Do I have any meetings on my calendar today?")).toBe("calendar.getEvents");
    expect(toolFor("Is it going to rain tomorrow?")).toBe("weather.current"); // "weather"-strength match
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
