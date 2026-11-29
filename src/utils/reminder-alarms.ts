import { Alert, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { waitingForUser } from "@/utils/user-wait";

/** Native side: `modules/reminder-alarms`. Why it's needed: `docs/PLATFORM_ISSUES.md`. */
export interface ReminderAlarmsNative {
  /** Sets every future reminder's alarm again; returns the ids of those whose time has passed. */
  restore(): Promise<string[]>;
}

let native: ReminderAlarmsNative | null = null;

/** Set at app start (`reminder-alarms-native.ts`), which keeps Expo's native code out of unit tests. */
export function attachReminderAlarms(module: ReminderAlarmsNative | null) {
  native = module;
}

export const REMINDER_CHANNEL_ID = "offlinemate-reminders-v2";

/** Exact alarms need the user's permission from Android 12 (API 31). */
export function needsExactAlarmPermission(): boolean {
  return Platform.OS === "android" && Number(Platform.Version) >= 31;
}

/** Whether Android will show reminders on time. If it can't be checked, don't tell people they'll be late. */
export async function remindersAreOnTime(): Promise<boolean> {
  if (!needsExactAlarmPermission()) return true;
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  } catch (e) {
    console.warn("[OfflineMate] Could not check the exact-alarm permission:", e);
    return true;
  }
}

/**
 * Opens Android's "Alarms & reminders" screen; resolves when the user comes back. If they turn the
 * permission off there, Android stops the app and this never resolves.
 */
export async function openOnTimeRemindersSetting(): Promise<boolean> {
  try {
    const { granted } = await waitingForUser(Notifications.requestExactAlarmPermissionsAsync());
    // Android also tells `ExactAlarmPermissionReceiver`; this makes sure before the reply says "on time".
    if (granted) await restoreReminders();
    return granted;
  } catch (e) {
    console.warn("[OfflineMate] Could not open the exact-alarm setting:", e);
    return remindersAreOnTime();
  }
}

/** Explains the permission before opening Android's screen. Resolves to whether reminders will be on time. */
export async function askForOnTimeReminders(): Promise<boolean> {
  const answer = new Promise<boolean>((resolve) => {
    Alert.alert(
      "Get reminders on time?",
      "Android can show reminders late, sometimes by an hour or more. To get them on time, turn on the switch for OfflineMate on the next screen.\n\n" +
        "If you turn it off later, Android cancels your reminders until you open OfflineMate again.",
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Open settings", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
  return (await waitingForUser(answer)) ? openOnTimeRemindersSetting() : false;
}

let restoring: Promise<void> | null = null;

async function restoreOnce(): Promise<void> {
  if (Platform.OS !== "android" || !native) return;
  const overdue = new Set(await native.restore());
  if (overdue.size === 0) return;
  // Without notification permission nothing would show, so keep them saved until it's allowed.
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  for (const request of await Notifications.getAllScheduledNotificationsAsync()) {
    if (!overdue.has(request.identifier)) continue;
    // Show it before removing it, so it can't be lost. It keeps its id, so if Android's own late
    // alarm goes off too, that replaces this notification instead of adding a second one.
    await Notifications.scheduleNotificationAsync({
      identifier: request.identifier,
      content: { title: "Late reminder", body: request.content.body },
      trigger: { channelId: REMINDER_CHANNEL_ID },
    });
    await Notifications.cancelScheduledNotificationAsync(request.identifier);
    console.log("[OfflineMate] Showed a late reminder:", request.identifier);
  }
}

/** Sets reminders' alarms again and shows late ones. Call when the app opens or comes to the front. */
export function restoreReminders(): Promise<void> {
  restoring ??= restoreOnce()
    .catch((e) => console.warn("[OfflineMate] Could not restore reminders:", e))
    .finally(() => {
      restoring = null;
    });
  return restoring;
}
