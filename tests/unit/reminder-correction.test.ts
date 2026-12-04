import { afterEach, beforeEach, vi } from "vitest";
import * as Notifications from "expo-notifications";
import { claimsReminderChange, claimsReminderDelete } from "@/ai/output-guard";
import {
  correctedDueDate,
  reminderCorrection,
  resolveReminderSeconds,
  resolveReminderText,
} from "@/tools/reminder-parser";
import {
  asksForReminderList,
  asksToDeleteReminder,
  changeLastReminder,
  deleteReminders,
  listReminders,
  setReminderTool,
} from "@/tools/reminders-tool";
import { setToolConversation } from "@/tools/tool-context";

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
    expect(resolveReminderText(undefined, "Set a reminder for Saturday 10 am: cancel the dentist")).toBe("cancel the dentist");
    expect(resolveReminderText(undefined, "remind me at 10:30 to call Sam")).toBe("call Sam");
  });

  it("splits at the colon after a time with minutes (release test R3)", () => {
    expect(resolveReminderText(undefined, "Set a reminder for tomorrow at 9:30: water the plants")).toBe("water the plants");
    expect(resolveReminderText(undefined, "Set a reminder for Saturday 10 am: cancel the dentist")).toBe("cancel the dentist");
  });

  it("doesn't cut the text at a colon in a web address or after 'to'", () => {
    expect(resolveReminderText(undefined, "remind me to check https://example.com/menu tomorrow")).toContain("https://example.com/menu");
    expect(resolveReminderText(undefined, "remind me to reply re: the invoice on Friday")).toContain("reply re: the invoice");
  });
});

describe("correcting the reminder just set", () => {
  it("recognises short corrections, and nothing else", () => {
    expect(reminderCorrection("I said 10 am")).toBe("10 am");
    expect(reminderCorrection("No, 10:30.")).toBe("10:30");
    expect(reminderCorrection("make it Sunday")).toBe("Sunday");
    // Also answered with the no-calendar reply after "There's no calendar on this phone to add this to." (useLLMChat).
    expect(reminderCorrection("Make it 11am")).not.toBeNull();
    expect(reminderCorrection("move it to Wednesday")).not.toBeNull();
    expect(reminderCorrection("I said 8 pm")).not.toBeNull();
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

  it("takes the same weekday as today to mean next week once that time is over", () => {
    // Saturday 5 Dec, 10:00; the reminder was for 11:00 today. "Make it Saturday" means next Saturday, not "already over".
    const saturday10am = new Date(2026, 11, 5, 10, 0, 0);
    vi.setSystemTime(saturday10am);
    expect(correctedDueDate("Saturday", new Date(2026, 11, 5, 9, 0, 0), saturday10am)).toEqual(new Date(2026, 11, 12, 9, 0, 0));
    // Only a weekday on its own moves a week: a time alone that's over is still over.
    expect(correctedDueDate("9 am", new Date(2026, 11, 5, 11, 0, 0), saturday10am)).toBeNull();
  });

  it("doesn't move a reminder set in another chat", async () => {
    setToolConversation("chat-a");
    await setReminderTool.execute({ query: "remind me on Saturday at 10 am to water the plants" });
    setToolConversation(null);
    vi.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
    expect(await changeLastReminder("make it 11 am", "chat-b")).toBeNull();
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    expect(await changeLastReminder("make it 11 am", "chat-a")).toMatch(/^Changed\./);
  });

  it("moves each chat's own reminder, even after another chat set one", async () => {
    vi.mocked(Notifications.scheduleNotificationAsync).mockResolvedValueOnce("bread").mockResolvedValueOnce("letter");
    setToolConversation("chat-b");
    await setReminderTool.execute({ query: "remind me on Friday at 4 pm to buy bread" });
    setToolConversation("chat-a");
    await setReminderTool.execute({ query: "remind me on Friday at 10 am to post the letter" });
    setToolConversation(null);
    vi.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
    expect(await changeLastReminder("I said 5 pm", "chat-b")).toMatch(/^Changed\. Reminder set for .+5:00.+: buy bread\./);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("bread");
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalledWith("letter");
  });

  it("moves the reminder: cancels the old one and sets the new one", async () => {
    vi.mocked(Notifications.scheduleNotificationAsync)
      .mockResolvedValueOnce("first")
      .mockResolvedValueOnce("second")
      .mockResolvedValueOnce("third");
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
    // The same time again keeps the reminder: it was cancelled and never set again.
    vi.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
    expect(await changeLastReminder("I said 11 am")).toMatch(/^It's already set for that time\./);
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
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
    expect(claimsReminderDelete("Okay, your reminder has been deleted.")).toBe(true);
    expect(claimsReminderDelete("The reminder is cancelled only if you uninstall the app.")).toBe(false);
    expect(claimsReminderChange("The reminder is cancelled only if you uninstall the app.")).toBe(false);
    expect(claimsReminderDelete("I have cancelled the reminder for Saturday.")).toBe(true);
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
    expect(list).toMatch(/^1. Today at 9:00.+: call the bank$/m);
    expect(list).toMatch(/^2. Sat, Dec 5 at 10:00.+: go to Raman book$/m);
    expect(list.indexOf("call the bank")).toBeLessThan(list.indexOf("Raman"));
    expect(list).not.toContain("download");
    await expect(listReminders(now)).resolves.toMatch(/^You have no reminders set\./);
  });

  it("says a reminder that's due but hasn't gone off is late, and 'due in' for one coming up soon", async () => {
    const reminder = (id: string, body: string, dueAt: number) =>
      ({ identifier: id, content: { title: "OfflineMate Reminder", body, data: { dueAt } }, trigger: null }) as never;
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([
      reminder("late", "stretch", now.getTime() - 10 * 60000),
      reminder("soon", "tea", now.getTime() + 20 * 60000),
    ]);
    const list = await listReminders(now);
    expect(list).toMatch(/^1\. Due at 1:41.+ \(late\): stretch$/m);
    expect(list).not.toContain("In 1 second");
    expect(await deleteReminders("delete the tea reminder", async () => true, now)).toMatch(/^Deleted the reminder due in 20 minutes: tea\./);
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([]);
  });
});

describe("deleting reminders from Chat", () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
  const saved = (id: string, body: string, dueAt: number) =>
    ({ identifier: id, content: { title: "OfflineMate Reminder", body, data: { dueAt } }, trigger: null }) as never;
  const four = () => [
    saved("bank", "call the bank", at(3, 9)),
    saved("book1", "go to Raman book", at(5, 10)),
    saved("book2", "go to Raman book", at(5, 10)),
    saved("milk", "buy milk", at(6, 18)),
    saved("mum", "call mum", at(6, 9)),
  ];
  const yes = vi.fn(async () => true);
  const cancelled = () => vi.mocked(Notifications.cancelScheduledNotificationAsync).mock.calls.map((c) => c[0]);
  beforeEach(async () => {
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue(four());
    // As if the user had just read the list.
    await listReminders(now);
    vi.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
    yes.mockClear();
  });
  afterEach(() => vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([]));

  it("recognises asking to delete, and not setting a reminder about cancelling", () => {
    for (const q of ["Delete reminder 2", "cancel my Saturday reminder", "remove all reminders", "cancel that reminder", "Get rid of the milk reminder"]) {
      expect(asksToDeleteReminder(q)).toBe(true);
    }
    for (const q of ["remind me to cancel the gym", "set a reminder to cancel Netflix on Friday", "Set a reminder for Saturday 10 am: cancel the dentist", "add reminder clear the desk at 5", "what reminders do I have?", "delete my notes"]) {
      expect(asksToDeleteReminder(q)).toBe(false);
    }
  });

  it("deletes by number, in the list's order", async () => {
    expect(await deleteReminders("delete reminder 4", yes, now)).toBe("Deleted the reminder for Sun, Dec 6 at 9:00 AM: call mum. You have 4 reminders left.");
    expect(cancelled()).toEqual(["mum"]);
    expect(await deleteReminders("cancel the second reminder", yes, now)).toMatch(/^Deleted the reminder for Sat, Dec 5 at 10:00 AM: go to Raman book\./);
    expect(await deleteReminders("delete reminder 9", yes, now)).toMatch(/^There's no reminder 9\. You have 5 reminders:\n1\. /);
  });

  it("deletes by what it says, or its day and time, and asks when several match", async () => {
    expect(await deleteReminders("get rid of the milk reminder", yes, now)).toMatch(/^Deleted the reminder for Sun, Dec 6 at 6:00 PM: buy milk\./);
    expect(await deleteReminders("cancel the reminder at 9 am tomorrow", yes, now)).toMatch(/^I couldn't find that reminder, so nothing was deleted\. You have 5 reminders:\n1\. /);
    expect(await deleteReminders("delete today's reminder", yes, now)).toMatch(/: call the bank\./);
    const which = await deleteReminders("cancel the Sunday reminder", yes, now);
    expect(which).toMatch(/^2 reminders match:\n4\. Sun, Dec 6 at 9:00 AM: call mum\n5\. Sun, Dec 6 at 6:00 PM: buy milk\nSay which one, for example "delete reminder 4"/);
    expect(cancelled()).toEqual(["milk", "bank"]);
  });

  it("deletes copies of the same reminder together", async () => {
    expect(await deleteReminders("delete the Raman book reminder", yes, now)).toBe(
      "Deleted the reminder for Sat, Dec 5 at 10:00 AM: go to Raman book (2 copies of the same reminder). You have 3 reminders left.",
    );
    expect(cancelled()).toEqual(["book1", "book2"]);
    expect(yes).not.toHaveBeenCalled();
  });

  it("asks before deleting several, and deletes nothing on Cancel", async () => {
    expect(await deleteReminders("delete all reminders", async () => false, now)).toBe("Nothing was deleted.");
    expect(cancelled()).toEqual([]);
    expect(await deleteReminders("delete all my reminders", yes, now)).toBe("Deleted 5 reminders. You have no reminders left.");
    expect(yes).toHaveBeenCalledWith(5);
    expect(await deleteReminders("remove Sunday's reminders", yes, now)).toBe("Deleted 2 reminders. You have 3 reminders left.");
  });

  it("deletes the one just set for 'cancel that reminder', and asks which otherwise", async () => {
    vi.mocked(Notifications.scheduleNotificationAsync).mockResolvedValueOnce("milk");
    await setReminderTool.execute({ query: "remind me on Sunday at 6 pm to buy milk" });
    // Not straight after "Reminder set …" (or in another chat): "the reminder" could be any of them.
    expect(await deleteReminders("delete the reminder", yes, now)).toMatch(/^Which one\? /);
    expect(await deleteReminders("cancel that reminder", yes, now, { afterReminderReply: true, conversationId: "other" })).toMatch(/^Which one\? /);
    expect(cancelled()).toEqual([]);
    expect(await deleteReminders("cancel that reminder", yes, now, { afterReminderReply: true })).toMatch(/^Deleted the reminder for .+: buy milk\./);
    expect(await deleteReminders("cancel that reminder", yes, now, { afterReminderReply: true })).toMatch(/^Which one\? You have 5 reminders:\n1\. /);
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValueOnce([]);
    expect(await deleteReminders("delete reminder 1", yes, now)).toBe("You have no reminders to delete.");
  });

  it("doesn't read ordinal words in a description as a number", async () => {
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([
      saved("bank", "call the bank", at(3, 9)),
      saved("aid", "book first aid course", at(5, 10)),
    ]);
    await listReminders(now);
    expect(await deleteReminders("cancel the first aid reminder", yes, now)).toMatch(/: book first aid course\./);
    expect(cancelled()).toEqual(["aid"]);
  });

  it("counts numbers in the list the user read, even after one has gone off", async () => {
    // "bank" (1) goes off after the list was shown; "delete reminder 2" is still Raman book, not the next one.
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue(four().slice(1));
    expect(await deleteReminders("delete reminder 2", yes, now)).toMatch(/^Deleted the reminder for Sat, Dec 5 at 10:00 AM: go to Raman book\./);
    expect(cancelled()).toEqual(["book1"]);
    expect(await deleteReminders("delete reminder 1", yes, now)).toMatch(/^Reminder 1 isn't set any more\. You have 4 reminders:\n1\. Sat/);
  });

  it("asks which for a bare plural, and deletes the ones just listed for 'all these'", async () => {
    expect(await deleteReminders("delete one of my reminders", yes, now)).toMatch(/^Which one\? You have 5 reminders:/);
    expect(yes).not.toHaveBeenCalled();
    await deleteReminders("cancel the Sunday reminder", yes, now);
    expect(await deleteReminders("delete all these reminders", yes, now)).toBe("Deleted 2 reminders. You have 3 reminders left.");
    expect(cancelled()).toEqual(["mum", "milk"]);
  });

  it("uses only the list shown in this chat for 'all these'", async () => {
    // Found reviewing 0.15.0: chat B's "delete all these reminders" deleted the ones chat A had listed.
    await deleteReminders("cancel the Sunday reminder", yes, now, { conversationId: "chat-a" });
    expect(await deleteReminders("delete all these reminders", yes, now, { conversationId: "chat-b" })).toMatch(
      /^Which ones\? You have 5 reminders:/,
    );
    expect(cancelled()).toEqual([]);
    expect(await deleteReminders("delete all these reminders", yes, now, { conversationId: "chat-a" })).toBe(
      "Deleted 2 reminders. You have 3 reminders left.",
    );
  });

  it("finds a reminder by its date with the month named", async () => {
    expect(await deleteReminders("delete the December 3 reminder", yes, now)).toMatch(/: call the bank\./);
    expect(await deleteReminders("cancel the reminder on the 3rd of December", yes, now)).toMatch(/: call the bank\./);
  });
});

describe("asking for the same reminder again", () => {
  afterEach(() => vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([]));

  it("doesn't set it twice, and a correction still moves it", async () => {
    const saturday10 = new Date(2026, 11, 5, 10, 0).getTime();
    vi.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([
      { identifier: "first", content: { title: "OfflineMate Reminder", body: "go to the bookshop", data: { dueAt: saturday10 } }, trigger: null } as never,
    ]);
    vi.mocked(Notifications.scheduleNotificationAsync).mockClear();
    const again = await setReminderTool.execute({ query: "remind me on Saturday at 10 am to go to the bookshop" });
    expect(again).toEqual({ ok: true, message: "That reminder is already set. Reminder set for Sat, Dec 5 at 10:00 AM: go to the bookshop." });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    // Another time or other words is another reminder.
    await setReminderTool.execute({ query: "remind me on Saturday at 11 am to go to the bookshop" });
    await setReminderTool.execute({ query: "remind me on Saturday at 10 am to call mum" });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });
});
