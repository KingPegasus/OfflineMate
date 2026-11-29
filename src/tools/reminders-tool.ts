import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import type { Tool } from "@/tools/tool-registry";
import { permissionOffMessage } from "@/tools/permission-message";
import {
  describeReminderTime,
  isPastTimeToday,
  resolveReminderSeconds,
  resolveReminderText,
} from "@/tools/reminder-parser";
import { useSettingsStore } from "@/stores/settings-store";
import { askForOnTimeReminders, remindersAreOnTime, REMINDER_CHANNEL_ID } from "@/utils/reminder-alarms";
import { waitingForUser } from "@/utils/user-wait";

const REMINDER_CHANNEL_LEGACY = "offlinemate-reminders";

async function ensureReminderChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    try {
      await Notifications.deleteNotificationChannelAsync(REMINDER_CHANNEL_LEGACY);
    } catch {
      // Old channel may not exist; ignore.
    }
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: "Reminders",
      // eslint-plugin-import cannot see enums re-exported from expo-notifications 58 typings; tsc checks this.
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.MAX,
      sound: "reminder_tone",
    });
    console.log("[OfflineMate] Reminder channel ready:", REMINDER_CHANNEL_ID);
  } catch (e) {
    console.warn("[OfflineMate] Could not create reminder channel:", e);
  }
}

/** The reply's warning when Android may show the reminder late; "" when it will be on time. */
async function lateWarning(): Promise<string> {
  if (await remindersAreOnTime()) return "";
  const { askedForOnTimeReminders, setAskedForOnTimeReminders } = useSettingsStore.getState();
  if (!askedForOnTimeReminders) {
    // Before the dialog, so leaving it open or closing the app doesn't show it every time.
    setAskedForOnTimeReminders(true);
    if (await askForOnTimeReminders()) return "";
  }
  return " Android may show it late. For on-time reminders, turn on On-time reminders in OfflineMate's Settings tab.";
}

export const setReminderTool: Tool = {
  name: "reminders.set",
  description: "Set a local reminder notification",
  keywords: ["remind", "reminder"],
  params: { optional: ["text", "seconds"] },
  execute: async (params) => {
    const sourceText = (params.text || params.query || "").trim();
    const text = resolveReminderText(params.text, params.query);
    const seconds = resolveReminderSeconds(params.seconds, sourceText);
    // `seconds` counts from now; the permission prompt below can take a while to answer.
    const requestedAt = Date.now();
    console.log("[OfflineMate] Reminder request:", { text, seconds, sourceText: sourceText.slice(0, 80) });

    if (seconds <= 0 && isPastTimeToday(sourceText)) {
      return {
        ok: false,
        message: "That time has already passed today. Say a later time, or \"tomorrow at ...\".",
      };
    }
    if (seconds <= 0) {
      return {
        ok: false,
        message: "I couldn't figure out when. Please say something like \"in 10 minutes\" or \"tomorrow\".",
      };
    }

    await ensureReminderChannel();
    const perm = await waitingForUser(Notifications.requestPermissionsAsync());
    console.log("[OfflineMate] Notification permission:", perm.status, perm.granted);
    if (!perm.granted) {
      return {
        ok: false,
        message: permissionOffMessage("Notifications"),
        errorCode: "PERMISSION_DENIED",
        retryable: true,
      };
    }
    // Count the time spent on the permission prompt, so "at 9" still rings at 9:00 (it rang at 9:01
    // after a minute on the prompt) and "in 10 minutes" means 10 minutes from asking.
    const waitedSeconds = Math.round((Date.now() - requestedAt) / 1000);
    const remaining = Math.max(1, seconds - waitedSeconds);
    await Notifications.scheduleNotificationAsync({
      content: { title: "OfflineMate Reminder", body: text },
      trigger:
        Platform.OS === "android"
          ? {
              // A date, not an interval: the saved reminder then says when it's due, which
              // `modules/reminder-alarms` needs to tell a late one from one going off right now.
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: new Date(Date.now() + remaining * 1000),
              channelId: REMINDER_CHANNEL_ID,
            }
          : { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: remaining },
    });
    console.log("[OfflineMate] Reminder scheduled in", remaining, "seconds:", text);
    // A full sentence, because chat shows it as-is when the model can't phrase a confirmation.
    // "in 20 minutes" needs "to go off", not "for": "Reminder set for in 20 minutes" read wrong.
    const when = describeReminderTime(remaining);
    // After the reminder is set, so it exists whatever they choose. If they turn the permission on,
    // `modules/reminder-alarms` makes this reminder exact too.
    const warning = await lateWarning();
    const lead = when.startsWith("in ") ? `Reminder set to go off ${when}` : `Reminder set for ${when}`;
    // "Remind me … to stretch." keeps the user's full stop in the text; don't add a second one.
    return { ok: true, message: `${lead}: ${text}${/[.!?]$/.test(text) ? "" : "."}${warning}` };
  },
};

