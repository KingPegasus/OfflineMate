import { afterEach, beforeEach, vi } from "vitest";
import * as Notifications from "expo-notifications";
import { claimsReminderChange } from "@/ai/output-guard";
import {
  correctedDueDate,
  reminderCorrection,
  resolveReminderSeconds,
  resolveReminderText,
} from "@/tools/reminder-parser";
import { asksForReminderList, changeLastReminder, listReminders, setReminderTool } from "@/tools/reminders-tool";

vi.mock("react-native", () => ({ Platform: { OS: "ios" }, Alert: { alert: vi.fn() } }));
vi.mock("expo-notifications", () => ({
  AndroidImportance: { MAX: 7 },
  SchedulableTriggerInputTypes: { DATE: "date", TIME_INTERVAL: "timeInterval" },
  requestPermissionsAsync: async () => ({ granted: true, status: "granted" }),
  scheduleNotificationAsync: vi.fn(async () => "id"),
  cancelScheduledNotificationAsync: vi.fn(async () => undefined),
  getAllScheduledNotificationsAsync: vi.fn(async () => []),
}));
vi.mock("@/utils/reminder-alarms", () => ({
  REMINDER_CHANNEL_ID: "reminders",
  remindersAreOnTime: async () => true,
  askForOnTimeReminders: async () => true,
}));

// Thursday 3 Dec 2026, 01:51, as in the report.
const now = new Date(2026, 11, 3, 1, 51, 0);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => vi.useRealTimers());

const due = (text: string) => new Date(now.getTime() + resolveReminderSeconds(undefined, text) * 1000);

describe("a reminder with the day and the time apart", () => {
  const said = "reminder for Saturday to go to Raman book at 10 a.m.";

  it("is set for Saturday at 10:00, not noon (reported on a Samsung S23 Ultra)", () => {
    expect(due(said)).toEqual(new Date(2026, 11, 5, 10, 0, 0));
    expect(due("Remind me on Friday to call the bank at 9:30 pm")).toEqual(new Date(2026, 11, 4, 21, 30, 0));
  });

  it("keeps only what to do in the reminder", () => {
    expect(resolveReminderText(undefined, said)).toBe("go to Raman book");
    expect(resolveReminderText(undefined, "set a reminder to buy milk on Saturday at 10 am")).toBe("buy milk");
    expect(resolveReminderText(undefined, "remind me to call mom at 9 pm on sunday")).toBe("call mom");
    expect(resolveReminderText(undefined, "remind me to go to the shop")).toBe("go to the shop");
  });
});

describe("correcting the reminder just set", () => {
  it("recognises short corrections, and nothing else", () => {
    expect(reminderCorrection("I said 10 am")).toBe("10 am");
    expect(reminderCorrection("No, 10:30.")).toBe("10:30");
    expect(reminderCorrection("make it Sunday")).toBe("Sunday");
    expect(reminderCorrection("change it to 9 pm")).toBe("9 pm");
    expect(reminderCorrection("10 am")).toBe("10 am");
    expect(reminderCorrection("at 10 am, not 12")).toBe("at 10 am");
    for (const other of ["thanks", "Saturday is fine", "remind me at 10 am to call Sam", "what time is it?"]) {
      expect(reminderCorrection(other)).toBeNull();
    }
  });

  it("keeps the day for a new time, and the time for a new day", () => {
    const saturdayNoon = new Date(2026, 11, 5, 12, 0, 0);
    expect(correctedDueDate("10 am", saturdayNoon)).toEqual(new Date(2026, 11, 5, 10, 0, 0));
    expect(correctedDueDate("Sunday", saturdayNoon)).toEqual(new Date(2026, 11, 6, 12, 0, 0));
    expect(correctedDueDate("Sunday at 9 pm", saturdayNoon)).toEqual(new Date(2026, 11, 6, 21, 0, 0));
    expect(correctedDueDate("1 am", new Date(2026, 11, 3, 12, 0, 0))).toBeNull();
  });

  it("moves the reminder: cancels the old one and sets the new one", async () => {
    vi.mocked(Notifications.scheduleNotificationAsync).mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    const set = await setReminderTool.execute({ query: "reminder for Saturday to go to Raman book at 10 a.m." });
    expect(set.ok).toBe(true);
    const changed = await changeLastReminder("make it 11 am");
    expect(changed).toMatch(/^Changed\. Reminder set for .+: go to Raman book\./);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("first");
    const trigger = vi.mocked(Notifications.scheduleNotificationAsync).mock.calls.at(-1)![0].trigger as { seconds: number };
    expect(new Date(now.getTime() + trigger.seconds * 1000)).toEqual(new Date(2026, 11, 5, 11, 0, 0));
    // Moving it again keeps the time exactly, and the same time again changes nothing.
    vi.setSystemTime(new Date(now.getTime() + 1234));
    expect(await changeLastReminder("make it Sunday")).toMatch(/^Changed\./);
    const sunday = vi.mocked(Notifications.scheduleNotificationAsync).mock.calls.at(-1)![0].trigger as { seconds: number };
    // iOS counts in whole seconds, so it's within a second.
    expect(Math.abs(Date.now() + sunday.seconds * 1000 - new Date(2026, 11, 6, 11, 0, 0).getTime())).toBeLessThan(1000);
    expect(await changeLastReminder("I said 11 am")).toMatch(/^It's already set for that time\./);
    expect(await changeLastReminder("thanks")).toBeNull();
  });
});

describe("a model that claims it changed a reminder", () => {
  it("is caught", () => {
    expect(claimsReminderChange("Reminder set for 10 am.")).toBe(true);
    expect(claimsReminderChange("Okay, your reminder has been updated to 10 am.")).toBe(true);
    expect(claimsReminderChange("I've changed the reminder to 10 am.")).toBe(true);
    expect(claimsReminderChange("It's already set for that time. Reminder set for Sun, Dec 6 at 10:00 AM: go to Raman book.")).toBe(true);
    expect(claimsReminderChange("Changed. Reminder set for Sun at 10:00 AM.")).toBe(true);
    expect(claimsReminderChange("A reminder is a note that tells you to do something.")).toBe(false);
    expect(claimsReminderChange("You can set a reminder by saying 'remind me'.")).toBe(false);
  });
});

describe("what reminders do I have?", () => {
  it("recognises the question, and not setting or deleting one", () => {
    for (const q of ["What reminders do I have?", "show my reminders", "Do I have any reminders", "list reminders"]) {
      expect(asksForReminderList(q)).toBe(true);
    }
    for (const q of ["remind me at 9 to call Sam", "set a reminder for Saturday", "delete my reminders", "what is a reminder app?"]) {
      expect(asksForReminderList(q)).toBe(q === "what is a reminder app?");
    }
  });

  it("lists OfflineMate's reminders, soonest first, from the saved time or Android's date", async () => {
    const reminder = (body: string, data: object | null, trigger: object | null, title = "OfflineMate Reminder") =>
      ({ identifier: body, content: { title, body, data }, trigger }) as never;
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValueOnce([
      reminder("go to Raman book", { dueAt: new Date(2026, 11, 5, 10, 0).getTime() }, null),
      reminder("call the bank", null, { type: "date", value: new Date(2026, 11, 3, 9, 0).getTime() }),
      reminder("download", null, null, "Downloading model"),
    ]);
    const list = await listReminders(now);
    expect(list.split("\n")[0]).toBe("You have 2 reminders:");
    expect(list).toMatch(/^• Today at 9:00.+: call the bank$/m);
    expect(list).toMatch(/^• Sat, Dec 5 at 10:00.+: go to Raman book$/m);
    expect(list.indexOf("call the bank")).toBeLessThan(list.indexOf("Raman"));
    expect(list).not.toContain("download");
    await expect(listReminders(now)).resolves.toMatch(/^You have no reminders set\./);
  });
});
