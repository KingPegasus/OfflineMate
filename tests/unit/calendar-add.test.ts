import { routeIntent, wantsCalendarAddIntent } from "@/ai/intent-router";
import { extractEventTitle, titleFromCommand } from "@/tools/calendar-tool";
import { dropRepeatedWriteSteps, selectToolFromInput } from "@/tools/tool-registry";

// The registry imports every tool; stub their native modules (these tests only need routing and parsing).
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-notifications", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-alarm", () => ({}));
vi.mock("@/native/ios-alarms", () => ({}));
vi.mock("@/db/database", () => ({ getDb: () => ({}) }));
vi.mock("@/context/context-indexer", () => ({ indexNoteForRetrieval: vi.fn() }));

describe("adding a calendar event in everyday words", () => {
  // Found testing 0.11.0 on iOS: "Add dentist appointment tomorrow at 3pm" went to the model, which echoed it.
  it.each([
    "Add dentist appointment tomorrow at 3pm",
    "Schedule lunch with Sara on Friday at 1pm",
    "Book a meeting with the bank next Monday at 10am",
    "Put my interview in the calendar tomorrow at 9:30",
  ])("%s → calendar.createEvent", (text) => {
    expect(routeIntent(text)).toBe("tool");
    expect(selectToolFromInput(text)?.name).toBe("calendar.createEvent");
  });

  // Found testing 0.15.0: any other name listed the day's events, or the model claimed "Weekly standup scheduled".
  it.each([
    ["Add yoga class on Tuesday at 7 am to my calendar", "Yoga class"],
    ["Schedule weekly standup on Monday at 10 am", "Weekly standup"],
    ["Put physio session in my calendar on Monday at 3 pm", "Physio session"],
    ["Book a call with the bank on Friday at 10 am", "Call with the bank"],
    ["Create a calendar event called physio session on Monday at 3 pm", "Physio session"],
  ])("%s → calendar.createEvent, titled %s", (text, title) => {
    expect(routeIntent(text)).toBe("tool");
    expect(selectToolFromInput(text)?.name).toBe("calendar.createEvent");
    expect(extractEventTitle(text)).toBe(title);
  });

  it("leaves reminders, alarms and calendar questions alone", () => {
    for (const text of [
      "Schedule a reminder for 5 pm",
      "What's on my calendar on Monday at 10 am?",
      "Do I have anything in my calendar tomorrow?",
      "How do I add a calendar to my phone?",
    ]) {
      expect(selectToolFromInput(text)?.name).not.toBe("calendar.createEvent");
    }
  });

  // Found reviewing 0.15.0: "schedule" or "book" with anything after it added an event ("Day", "Taxi").
  it.each([
    "Can you schedule my day tomorrow?",
    "Schedule my week next Monday",
    "Book a taxi at 6 am",
    "Book me a cab tomorrow at 7",
    "Book a table for two at 8 pm",
    "Book a flight to London next Monday",
    "Schedule some time to rest tomorrow",
  ])("%s isn't a calendar event", (text) => {
    expect(wantsCalendarAddIntent(text.toLowerCase())).toBe(false);
  });

  it("still adds events that say what they are", () => {
    for (const text of [
      "book me a doctor's appointment tomorrow at 10 am",
      "book a meeting room for the team meeting tomorrow at 10",
      "schedule a call with the bank on friday at 10 am",
      "schedule my dentist appointment on monday at 3 pm",
    ]) {
      expect(wantsCalendarAddIntent(text)).toBe(true);
    }
  });

  it("needs a day or time, so coding and how-to questions stay direct", () => {
    expect(wantsCalendarAddIntent("how do i add an event listener in javascript")).toBe(false);
    // The add verb has to start the request.
    expect(wantsCalendarAddIntent("what should i make for dinner tonight?")).toBe(false);
    expect(wantsCalendarAddIntent("can you book a meeting with the bank tomorrow at 10am")).toBe(true);
    expect(routeIntent("How do I make a meeting agenda?")).not.toBe("tool");
    expect(selectToolFromInput("Do I have a dentist appointment tomorrow?")?.name).not.toBe("calendar.createEvent");
  });

  it("titles the event without the command words", () => {
    expect(extractEventTitle("Add dentist appointment tomorrow at 3pm")).toBe("Dentist appointment");
    expect(extractEventTitle("Schedule lunch with Sara on Friday at 1pm")).toBe("Lunch with Sara");
    expect(extractEventTitle("Add a call with Ali to my calendar tomorrow at 5pm")).toBe("Call with Ali");
    expect(extractEventTitle("Schedule a meeting with John tomorrow at 2pm")).toBe("With John");
  });
});

describe("calendar.createEvent from a plan", () => {
  it("takes the title from the user's words over the planner's", () => {
    expect(titleFromCommand("Book a meeting with the bank on Friday at 10am")).toBe("meeting with the bank");
    expect(titleFromCommand("Put my interview in the calendar tomorrow at 9:30")).toBe("interview");
    expect(titleFromCommand("What's on my calendar tomorrow?")).toBeNull();
    // Found testing 0.14.0: the weekday stayed in the title ("Dentist appointment Friday").
    expect(titleFromCommand("Add dentist appointment Friday at 3pm")).toBe("dentist appointment");
    expect(extractEventTitle("Add dentist appointment Friday at 3pm")).toBe("Dentist appointment");
    expect(titleFromCommand("Add Friday standup at 9am")).toBe("Friday standup");
  });

  it("keeps write steps that carry their own text (two different reminders)", () => {
    const steps = [
      { id: "1", description: "first", toolName: "reminders.set", args: { text: "at 9 to call mom" } },
      { id: "2", description: "second", toolName: "reminders.set", args: { text: "at 5 to buy milk" } },
    ];
    expect(dropRepeatedWriteSteps(steps).map((s) => s.id)).toEqual(["1", "2"]);
  });

  it("drops a repeated write step for the same message, so one request adds one event", () => {
    const steps = [
      { id: "1", description: "add", toolName: "calendar.createEvent", args: { title: "The bank" } },
      { id: "2", description: "add again", toolName: "calendar.createEvent", args: { title: "Meeting with the bank" } },
      { id: "3", description: "look", toolName: "calendar.getEvents" },
      { id: "4", description: "reply" },
    ];
    expect(dropRepeatedWriteSteps(steps).map((s) => s.id)).toEqual(["1", "3", "4"]);
  });
});

// Found in the 0.15.0 scenario run on the emulator: "Add dentist checkup Monday at 10am" went to the model, which
// replied "Dentist checkup scheduled for Monday at 10am." and added nothing.
describe("adding an event by name, day and time", () => {
  it.each([
    ["Add dentist checkup Monday at 10am", "Dentist checkup"],
    ["Add board review Thursday at 2pm", "Board review"],
    ["Add piano lesson on Friday at 4:30 pm", "Piano lesson"],
  ])("%s", (message, title) => {
    expect(wantsCalendarAddIntent(message.toLowerCase())).toBe(true);
    expect(selectToolFromInput(message)?.name).toBe("calendar.createEvent");
    expect(extractEventTitle(message)).toBe(title);
  });

  it.each([
    "Add a note to call the bank tomorrow at 9am",
    "Add a reminder for Monday at 10am",
    "Add an alarm for tomorrow at 6am",
    "Add 5 and 7",
    "Add salt to the soup",
  ])("leaves %s alone", (message) => {
    expect(wantsCalendarAddIntent(message.toLowerCase())).toBe(false);
  });
});
