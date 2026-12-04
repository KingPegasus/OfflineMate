import * as Calendar from "expo-calendar/legacy";
import { createCalendarTool, describeExistingEvent, EVENT_REPLY, findSameEvent, moveLastEvent } from "@/tools/calendar-tool";
import { setToolConversation } from "@/tools/tool-context";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-calendar/legacy", () => ({
  EntityTypes: { EVENT: "event" },
  getCalendarPermissionsAsync: vi.fn(async () => ({ granted: true })),
  requestCalendarPermissionsAsync: vi.fn(async () => ({ granted: true })),
  getCalendarsAsync: vi.fn(async () => [{ id: "cal", allowsModifications: true }]),
  getEventsAsync: vi.fn(async () => []),
  createEventAsync: vi.fn(async () => "new"),
  updateEventAsync: vi.fn(async () => "moved"),
  getEventAsync: vi.fn(async () => ({ id: "dentist", title: "Dentist appointment", location: "Main St", notes: "Bring X-rays", allDay: false, availability: "busy", alarms: [{ relativeOffset: -30 }] })),
}));

// Thursday 3 Dec 2026, 09:00.
const now = new Date(2026, 11, 3, 9, 0);
const monday3pm = new Date(2026, 11, 7, 15, 0);
const event = (title: string, start: Date) => ({
  id: "old",
  title,
  startDate: start.toISOString(),
  endDate: new Date(start.getTime() + 3600000).toISOString(),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.mocked(Calendar.createEventAsync).mockClear();
});
afterEach(() => vi.useRealTimers());

describe("adding the same event again", () => {
  it("finds an event with the same title at the same time, ignoring case", async () => {
    vi.mocked(Calendar.getEventsAsync).mockResolvedValueOnce([event("Dentist Appointment", monday3pm)] as never);
    expect(await findSameEvent(["cal"], "dentist appointment", monday3pm)).toEqual({ id: "old", end: new Date(2026, 11, 7, 16, 0), recurring: false });
    // Android only returns events that end inside the range, so it has to reach past a long event's end.
    const [, from, until] = vi.mocked(Calendar.getEventsAsync).mock.calls.at(-1)!;
    expect(from.getTime()).toBeLessThanOrEqual(monday3pm.getTime() - 60000);
    expect(until.getTime()).toBeGreaterThanOrEqual(monday3pm.getTime() + 24 * 3600000);
    vi.mocked(Calendar.getEventsAsync).mockResolvedValueOnce([event("Team sync", monday3pm)] as never);
    expect(await findSameEvent(["cal"], "Dentist appointment", monday3pm)).toBeNull();
  });

  it("doesn't add it twice, and says so", async () => {
    vi.mocked(Calendar.getEventsAsync).mockResolvedValueOnce([event("Dentist appointment", monday3pm)] as never);
    const result = await createCalendarTool.execute({ query: "Add dentist appointment on Monday at 3 pm to my calendar" });
    expect(result.ok).toBe(true);
    expect(result.message).toBe(describeExistingEvent("Dentist appointment", monday3pm, new Date(2026, 11, 7, 16, 0)));
    expect(result.message).toMatch(/^"Dentist appointment" is already in your calendar .+, so it wasn't added again\.$/);
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
  });

  it("adds it when there's no such event, or when the calendar can't be read", async () => {
    expect((await createCalendarTool.execute({ query: "Add dentist appointment on Monday at 3 pm" })).message).toMatch(/^Added "Dentist appointment"/);
    vi.mocked(Calendar.getEventsAsync).mockRejectedValueOnce(new Error("no access"));
    expect((await createCalendarTool.execute({ query: "Add dentist appointment on Monday at 3 pm" })).message).toMatch(/^Added/);
    expect(Calendar.createEventAsync).toHaveBeenCalledTimes(2);
  });
});

describe("correcting the event just added", () => {
  it("moves it, keeping its day or time and its length, instead of adding another", async () => {
    vi.mocked(Calendar.createEventAsync).mockResolvedValueOnce("dentist");
    const added = await createCalendarTool.execute({ query: "Add dentist appointment on Monday at 3 pm" });
    expect(EVENT_REPLY.test(added.message)).toBe(true);
    vi.mocked(Calendar.updateEventAsync).mockClear();
    const moved = await moveLastEvent("make it 4 pm", now);
    expect(moved).toMatch(/^Moved "Dentist appointment" to Mon, Dec 7, 4:00.+5:00.+\.$/);
    // Its own title, place and notes go back with the new times: iOS sets every field from what's passed.
    expect(Calendar.updateEventAsync).toHaveBeenCalledWith("dentist", {
      title: "Dentist appointment",
      location: "Main St",
      notes: "Bring X-rays",
      allDay: false,
      availability: "busy",
      // Android's update deletes every alert not passed, so its 30-minute alert goes back too.
      alarms: [{ relativeOffset: -30 }],
      startDate: new Date(2026, 11, 7, 16, 0),
      endDate: new Date(2026, 11, 7, 17, 0),
    });
    expect(EVENT_REPLY.test(moved!)).toBe(true);
    expect(await moveLastEvent("move it to Tuesday", now)).toMatch(/Dec 8.+4:00/);
    expect(vi.mocked(Calendar.updateEventAsync).mock.calls.at(-1)![1]).toMatchObject({
      title: "Dentist appointment",
      startDate: new Date(2026, 11, 8, 16, 0),
      endDate: new Date(2026, 11, 8, 17, 0),
    });
    expect(await moveLastEvent("I said 4 pm", now)).toMatch(/^"Dentist appointment" is already at that time: /);
    expect(Calendar.createEventAsync).toHaveBeenCalledTimes(1);
  });

  it("leaves other messages to chat, and says when it can't move it", async () => {
    expect(await moveLastEvent("thanks", now)).toBeNull();
    expect(await moveLastEvent("I said 1 am today", now)).toMatch(/^That time is already over/);
    vi.mocked(Calendar.updateEventAsync).mockRejectedValueOnce(new Error("gone"));
    expect(await moveLastEvent("make it 6 pm", now)).toMatch(/^I couldn't move "Dentist appointment"/);
    // Forgotten after that, so a later correction doesn't try again.
    expect(await moveLastEvent("make it 7 pm", now)).toBeNull();
  });

  it("doesn't move a repeating event found as a duplicate", async () => {
    vi.mocked(Calendar.getEventsAsync).mockResolvedValueOnce([
      { ...event("Dentist appointment", monday3pm), recurrenceRule: { frequency: "weekly" } },
    ] as never);
    const result = await createCalendarTool.execute({ query: "Add dentist appointment on Monday at 3 pm" });
    expect(result.message).toMatch(/already in your calendar/);
    vi.mocked(Calendar.updateEventAsync).mockClear();
    // Moving it would move every week's copy; the app says so instead of leaving it to the model.
    expect(await moveLastEvent("make it 4 pm", now)).toBe(
      `"Dentist appointment" repeats, so I didn't move it: that would move every one. To change it, open your Calendar app.`,
    );
    expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
  });

  it("only moves an event added in the same chat", async () => {
    setToolConversation("chat-a");
    vi.mocked(Calendar.createEventAsync).mockResolvedValueOnce("dentist");
    await createCalendarTool.execute({ query: "Add dentist appointment on Monday at 3 pm" });
    setToolConversation(null);
    expect(await moveLastEvent("make it 4 pm", now, "chat-b")).toBeNull();
    expect(await moveLastEvent("make it 4 pm", now, "chat-a")).toMatch(/^Moved "Dentist appointment"/);
  });

  it("moves each chat's own event, even after another chat added one", async () => {
    setToolConversation("chat-b");
    vi.mocked(Calendar.createEventAsync).mockResolvedValueOnce("lunch");
    await createCalendarTool.execute({ query: "Add team lunch on Monday at 1 pm" });
    setToolConversation("chat-a");
    vi.mocked(Calendar.createEventAsync).mockResolvedValueOnce("dentist");
    await createCalendarTool.execute({ query: "Add dentist appointment on Tuesday at 3 pm" });
    setToolConversation(null);
    vi.mocked(Calendar.updateEventAsync).mockClear();
    expect(await moveLastEvent("make it 2 pm", now, "chat-b")).toMatch(/^Moved "Team lunch" to Mon, Dec 7, 2:00/);
    expect(vi.mocked(Calendar.updateEventAsync).mock.calls[0]![0]).toBe("lunch");
  });
});

// Found in the 0.15.0 regression run: after 'Added "Board review"…' and the delete reply, "Cancel that, make it 3pm"
// went to the model. The delete reply that names the event counts as an event reply, so the correction moves it.
describe("after the delete reply", () => {
  it("counts the reply that names the event as an event reply, and not the one that doesn't", async () => {
    const { eventDeleteReply } = await import("@/tools/event-delete");
    expect(EVENT_REPLY.test(eventDeleteReply("Board review"))).toBe(true);
    expect(EVENT_REPLY.test(eventDeleteReply(null))).toBe(false);
  });
});
