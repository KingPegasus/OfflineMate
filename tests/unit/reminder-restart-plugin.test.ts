import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
type Receiver = {
  $: Record<string, string>;
  "intent-filter"?: { action: { $: Record<string, string> }[] }[];
};
const plugin = require("../../plugins/with-reminder-restart.js") as {
  replaceExpoReceiver(application: { receiver?: Receiver[] }): { receiver: Receiver[] };
  EXPO_RECEIVER: string;
  EXPO_ACTION: string;
};
const appJson = require("../../app.json") as { expo: { plugins: unknown[] } };
const expoManifest = readFileSync("node_modules/expo-notifications/android/src/main/AndroidManifest.xml", "utf8");
const ourManifest = readFileSync("modules/reminder-alarms/android/src/main/AndroidManifest.xml", "utf8");
const ourReceiver = ourManifest.slice(ourManifest.indexOf("ReminderRestartReceiver"));

describe("reminders after a restart or an app update", () => {
  it("only lets Expo handle its own notification events", () => {
    const other: Receiver = { $: { "android:name": "other.Receiver" } };
    const once = plugin.replaceExpoReceiver({ receiver: [other] });
    const twice = plugin.replaceExpoReceiver(once);
    expect(twice.receiver).toHaveLength(2);
    expect(twice.receiver[0]).toBe(other);
    const expo = twice.receiver[1];
    expect(expo.$).toMatchObject({
      "android:name": plugin.EXPO_RECEIVER,
      "android:exported": "false",
      "tools:node": "replace",
    });
    const actions = expo["intent-filter"]!.flatMap((f) => f.action.map((a) => a.$["android:name"]));
    expect(actions).toEqual([plugin.EXPO_ACTION]);
  });

  it("is registered in app.json", () => {
    expect(appJson.expo.plugins).toContain("./plugins/with-reminder-restart");
  });

  // Fails if an update adds or renames an event. Without it, reminders wouldn't be set again.
  it("handles every event Expo's receiver had, except Expo's own", () => {
    const start = expoManifest.indexOf(".service.NotificationsService");
    const expoReceiver = expoManifest.slice(start, expoManifest.indexOf("</receiver>", start));
    const events = [...expoReceiver.matchAll(/<action android:name="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((name) => name !== plugin.EXPO_ACTION);
    expect(events).toContain("android.intent.action.BOOT_COMPLETED");
    for (const event of events) expect(ourReceiver).toContain(`"${event}"`);
  });

  it("shows a missed reminder before removing it, and only if notifications are on", () => {
    const code = readFileSync(
      "modules/reminder-alarms/android/src/main/java/com/offlinemate/reminderalarms/ReminderAlarms.kt",
      "utf8",
    );
    const receiver = code.slice(code.indexOf("class ReminderRestartReceiver"), code.indexOf("class ReminderAlarmsModule"));
    const allowed = receiver.indexOf("areNotificationsEnabled()");
    const shown = receiver.indexOf("NotificationsService.receive(");
    const removed = receiver.indexOf("removeScheduledNotifications(");
    expect(allowed).toBeGreaterThan(-1);
    expect(shown).toBeGreaterThan(allowed);
    expect(removed).toBeGreaterThan(shown);
  });
});
