import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "@/stores/settings-store";
import { setReminderTool } from "@/tools/reminders-tool";
import {
  askForOnTimeReminders,
  attachReminderAlarms,
  needsExactAlarmPermission,
  remindersAreOnTime,
  restoreReminders,
} from "@/utils/reminder-alarms";

type Button = { text: string; onPress?: () => void };

const h = vi.hoisted(() => ({
  platform: { OS: "android" as string, Version: 34 as number },
  exact: { granted: false, afterRequest: false, fails: false },
  notificationsAllowed: true,
  saved: [] as { identifier: string; content: { body: string } }[],
  overdue: [] as string[],
  press: "Not now" as string | null,
  alerts: [] as { title: string; message: string }[],
  log: [] as string[],
  scheduled: [] as { identifier?: string; content: Record<string, unknown>; trigger: Record<string, unknown> }[],
  restore: vi.fn(),
  request: vi.fn(),
  showFails: false,
}));

vi.mock("react-native", () => ({
  Platform: h.platform,
  Alert: {
    alert: (title: string, message: string, buttons: Button[], options: { onDismiss: () => void }) => {
      h.alerts.push({ title, message });
      if (h.press === null) options.onDismiss();
      else buttons.find((b) => b.text === h.press)?.onPress?.();
    },
  },
}));
vi.mock("expo-notifications", () => ({
  AndroidImportance: { MAX: 7 },
  SchedulableTriggerInputTypes: { DATE: "date", TIME_INTERVAL: "timeInterval" },
  deleteNotificationChannelAsync: async () => undefined,
  setNotificationChannelAsync: async () => undefined,
  requestPermissionsAsync: async () => ({ granted: true, status: "granted" }),
  getPermissionsAsync: async () => ({ granted: h.notificationsAllowed }),
  getExactAlarmPermissionsAsync: async () => {
    if (h.exact.fails) throw new Error("unavailable");
    return { granted: h.exact.granted };
  },
  requestExactAlarmPermissionsAsync: h.request,
  getAllScheduledNotificationsAsync: async () => [...h.saved],
  scheduleNotificationAsync: async (r: (typeof h.scheduled)[number]) => {
    if (h.showFails) throw new Error("could not show");
    h.log.push(`show ${r.identifier ?? "new"}`);
    h.scheduled.push(r);
    return "id";
  },
  cancelScheduledNotificationAsync: async (id: string) => {
    h.log.push(`remove ${id}`);
    h.saved = h.saved.filter((r) => r.identifier !== id);
  },
}));

beforeEach(() => {
  h.platform.OS = "android";
  h.platform.Version = 34;
  h.exact = { granted: false, afterRequest: false, fails: false };
  h.notificationsAllowed = true;
  h.saved = [];
  h.overdue = [];
  h.press = "Not now";
  h.alerts = [];
  h.log = [];
  h.scheduled = [];
  h.showFails = false;
  h.restore.mockReset().mockImplementation(async () => h.overdue);
  attachReminderAlarms({ restore: h.restore });
  h.request.mockReset().mockImplementation(async () => {
    h.exact.granted = h.exact.afterRequest;
    return { granted: h.exact.granted };
  });
  useSettingsStore.setState({ askedForOnTimeReminders: false });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const remind = () => setReminderTool.execute({ text: "Remind me in 20 minutes to stretch" });

describe("the exact-alarm permission", () => {
  it("only exists on Android 12 and newer", async () => {
    expect(needsExactAlarmPermission()).toBe(true);
    h.platform.Version = 30;
    expect(needsExactAlarmPermission()).toBe(false);
    expect(await remindersAreOnTime()).toBe(true);
    h.platform.OS = "ios";
    h.platform.Version = 27;
    expect(needsExactAlarmPermission()).toBe(false);
  });

  it("doesn't warn when it can't be checked", async () => {
    h.exact.fails = true;
    expect(await remindersAreOnTime()).toBe(true);
  });

  it("explains first, and opens Android's screen only when asked to", async () => {
    expect(await askForOnTimeReminders()).toBe(false);
    expect(h.alerts[0]?.message).toMatch(/late.*turn on the switch for OfflineMate on the next screen.*cancels your reminders until you open OfflineMate/s);
    expect(h.request).not.toHaveBeenCalled();
    h.press = null; // Back or a tap outside.
    expect(await askForOnTimeReminders()).toBe(false);
    expect(h.request).not.toHaveBeenCalled();
  });

  it("sets existing reminders again once it's on", async () => {
    h.press = "Open settings";
    h.exact.afterRequest = true;
    expect(await askForOnTimeReminders()).toBe(true);
    expect(h.restore).toHaveBeenCalledTimes(1);
  });
});

describe("setting a reminder", () => {
  it("saves it as a date, in the reminder channel, before asking", async () => {
    const before = Date.now();
    await remind();
    const { trigger } = h.scheduled[0]!;
    expect(trigger).toMatchObject({ type: "date", channelId: "offlinemate-reminders-v2" });
    expect((trigger.date as Date).getTime()).toBeGreaterThanOrEqual(before + 20 * 60_000 - 1000);
    expect(h.alerts).toHaveLength(1);
  });

  it("still sets it after Not now, says it may be late, and doesn't ask again", async () => {
    expect((await remind()).message).toMatch(/^Reminder set to go off in 20 minutes: stretch\. Android may show it late\..*On-time reminders/);
    const second = await remind();
    expect(second.ok).toBe(true);
    expect(second.message).toMatch(/may show it late/);
    expect(h.alerts).toHaveLength(1);
    expect(h.scheduled).toHaveLength(2);
  });

  it("doesn't warn when it's on, or after it's turned on", async () => {
    h.exact.granted = true;
    expect((await remind()).message).toBe("Reminder set to go off in 20 minutes: stretch.");
    expect(h.alerts).toHaveLength(0);
    h.exact = { granted: false, afterRequest: true, fails: false };
    h.press = "Open settings";
    expect((await remind()).message).toBe("Reminder set to go off in 20 minutes: stretch.");
  });

  it("warns when they come back without turning it on", async () => {
    h.press = "Open settings";
    expect((await remind()).message).toMatch(/may show it late/);
  });

  it("is unchanged on iOS", async () => {
    h.platform.OS = "ios";
    expect((await remind()).message).toBe("Reminder set to go off in 20 minutes: stretch.");
    expect(h.scheduled[0]?.trigger).toMatchObject({ type: "timeInterval", seconds: 1200 });
    expect(h.alerts).toHaveLength(0);
  });
});

describe("restoring reminders", () => {
  const reminder = (identifier: string) => ({ identifier, content: { body: `do ${identifier}` } });

  it("shows a late one, with its own id, before removing it, and leaves the rest", async () => {
    h.saved = [reminder("late"), reminder("future")];
    h.overdue = ["late"];
    await restoreReminders();
    expect(h.log).toEqual(["show late", "remove late"]);
    expect(h.scheduled[0]).toMatchObject({ identifier: "late", content: { title: "Late reminder", body: "do late" } });
    expect(h.saved.map((r) => r.identifier)).toEqual(["future"]);
  });

  it("never schedules future ones from JS, which would restart an interval", async () => {
    h.saved = [reminder("future")];
    await restoreReminders();
    expect(h.restore).toHaveBeenCalledTimes(1);
    expect(h.log).toEqual([]);
  });

  it("keeps a late one that can't be shown", async () => {
    h.saved = [reminder("late")];
    h.overdue = ["late"];
    h.notificationsAllowed = false;
    await restoreReminders();
    expect(h.saved).toHaveLength(1);
    h.notificationsAllowed = true;
    h.showFails = true;
    await restoreReminders();
    expect(h.saved).toHaveLength(1);
  });

  it("runs once when the app opens and comes to the front together, and again later", async () => {
    h.saved = [reminder("late")];
    h.overdue = ["late"];
    await Promise.all([restoreReminders(), restoreReminders()]);
    expect(h.restore).toHaveBeenCalledTimes(1);
    expect(h.log).toEqual(["show late", "remove late"]);
    await restoreReminders();
    expect(h.restore).toHaveBeenCalledTimes(2);
  });

  it("does nothing without the native module", async () => {
    attachReminderAlarms(null);
    h.saved = [reminder("late")];
    await restoreReminders();
    expect(h.saved).toHaveLength(1);
  });

  it("does nothing on iOS", async () => {
    h.platform.OS = "ios";
    await restoreReminders();
    expect(h.restore).not.toHaveBeenCalled();
  });
});

describe("what the app declares", () => {
  const manifest = readFileSync("modules/reminder-alarms/android/src/main/AndroidManifest.xml", "utf8");
  const app = JSON.parse(readFileSync("app.json", "utf8")) as { expo: { android: { permissions: string[] } } };

  it("asks for SCHEDULE_EXACT_ALARM, never USE_EXACT_ALARM", () => {
    expect(manifest).toContain('<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />');
    expect(manifest).not.toContain('"android.permission.USE_EXACT_ALARM"');
    expect(app.expo.android.permissions).toContain("SCHEDULE_EXACT_ALARM");
    expect(app.expo.android.permissions.join()).not.toContain("USE_EXACT_ALARM");
  });

  it("listens for the permission being turned on, from the system only", () => {
    expect(manifest).toContain("android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED");
    expect(manifest).toMatch(/ExactAlarmPermissionReceiver"\s+android:exported="false"/);
  });
});
