import * as Calendar from "expo-calendar/legacy";
import { createCalendarTool, describeExistingEvent, findSameEvent } from "@/tools/calendar-tool";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-calendar/legacy", () => ({
  EntityTypes: { EVENT: "event" },
  getCalendarPermissionsAsync: vi.fn(async () => ({ granted: true })),
  requestCalendarPermissionsAsync: vi.fn(async () => ({ granted: true })),
  getCalendarsAsync: vi.fn(async () => [{ id: "cal", allowsModifications: true }]),
  getEventsAsync: vi.fn(async () => []),
  createEventAsync: vi.fn(async () => "new"),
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
    expect(await findSameEvent(["cal"], "dentist appointment", monday3pm)).toEqual({ id: "old", end: new Date(2026, 11, 7, 16, 0) });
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
