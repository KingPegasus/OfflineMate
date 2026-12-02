import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import type { Tool } from "@/tools/tool-registry";
import { permissionOffMessage } from "@/tools/permission-message";
import {
  correctedDueDate,
  describeReminderTime,
  reminderCorrection,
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

const REMINDER_TITLE = "OfflineMate Reminder";
const MAX_LISTED = 10;

/** "What reminders do I have?", "show my reminders", "do I have any reminders?" (not setting or deleting one). */
export function asksForReminderList(message: string): boolean {
  const t = message.trim().toLowerCase();
  if (!/\breminders?\b/.test(t) || /\bremind me\b|\b(?:set|add|create|make|cancel|delete|remove|clear|change|move)\b/.test(t)) {
    return false;
  }
  return /\b(?:what|which|show|list|see|any|all|my|upcoming|pending|have)\b/.test(t) && t.split(/\s+/).length <= 10;
}

/** When a scheduled reminder is due: saved with it, or Android's date trigger for older ones. */
function dueTime(request: Notifications.NotificationRequest): number | null {
  const saved = (request.content.data as { dueAt?: unknown } | null)?.dueAt;
  if (typeof saved === "number") return saved;
  const trigger = request.trigger as { type?: string; value?: unknown } | null;
  return trigger?.type === "date" && typeof trigger.value === "number" ? trigger.value : null;
}

/** The app's answer to "What reminders do I have?": every reminder still to come, soonest first. */
export async function listReminders(now: Date = new Date()): Promise<string> {
  const reminders = (await Notifications.getAllScheduledNotificationsAsync())
    .filter((r) => r.content.title === REMINDER_TITLE)
    .map((r) => ({ text: r.content.body || "Reminder", due: dueTime(r) }))
    .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  if (reminders.length === 0) return 'You have no reminders set. To set one, say for example "Remind me tomorrow at 9 am to call the bank."';
  const lines = reminders.slice(0, MAX_LISTED).map(({ text, due }) => {
    const when = due ? describeReminderTime(Math.max(1, Math.round((due - now.getTime()) / 1000)), now) : "time not known";
    return `• ${when[0].toUpperCase()}${when.slice(1)}: ${text}`;
  });
  const more = reminders.length > MAX_LISTED ? `\n…and ${reminders.length - MAX_LISTED} more.` : "";
  const count = reminders.length === 1 ? "You have 1 reminder:" : `You have ${reminders.length} reminders:`;
  return `${count}\n${lines.join("\n")}${more}`;
}

/** The reminder set last in this run of the app, so "I said 10 am" can move it. */
let lastReminder: { id: string; text: string; due: Date } | null = null;

async function scheduleReminder(text: string, seconds: number): Promise<void> {
  const due = new Date(Date.now() + seconds * 1000);
  // Kept to the nearest minute, so moving it to another day keeps "10:00" rather than drifting to 9:59.
  const remembered = new Date(Math.round(due.getTime() / 60000) * 60000);
  const id = await Notifications.scheduleNotificationAsync({
    // `dueAt`: iOS keeps only the delay, so "What reminders do I have?" reads when it's due from here.
    content: { title: REMINDER_TITLE, body: text, data: { dueAt: due.getTime() } },
    trigger:
      Platform.OS === "android"
        ? {
            // A date, not an interval: the saved reminder then says when it's due, which
            // `modules/reminder-alarms` needs to tell a late one from one going off right now.
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: due,
            channelId: REMINDER_CHANNEL_ID,
          }
        : { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds },
  });
  lastReminder = { id, text, due: remembered };
}

function confirmation(text: string, seconds: number): string {
  // "in 20 minutes" needs "to go off", not "for": "Reminder set for in 20 minutes" read wrong.
  const when = describeReminderTime(seconds);
  const lead = when.startsWith("in ") ? `Reminder set to go off ${when}` : `Reminder set for ${when}`;
  // "Remind me … to stretch." keeps the user's full stop in the text; don't add a second one.
  return `${lead}: ${text}${/[.!?]$/.test(text) ? "" : "."}`;
}

/**
 * Moves the reminder just set when the reply corrects its time: "I said 10 am", "no, 10:30", "make it Sunday". Null
 * when the message isn't a correction or no reminder was set in this run of the app; then chat carries on as usual.
 * Before, the model answered these with "Reminder set for 10 am." and nothing changed.
 */
export async function changeLastReminder(message: string): Promise<string | null> {
  const when = reminderCorrection(message);
  const previous = lastReminder;
  if (!when || !previous) return null;
  const due = correctedDueDate(when, previous.due);
  if (!due) return `That time is already over, so the reminder wasn't changed. Say a later time, like "Saturday at 10 am".`;
  await Notifications.cancelScheduledNotificationAsync(previous.id).catch((err: unknown) => {
    console.warn("[OfflineMate] Couldn't cancel the earlier reminder:", err);
  });
  const seconds = Math.max(1, Math.round((due.getTime() - Date.now()) / 1000));
  if (Math.abs(due.getTime() - previous.due.getTime()) < 60000) {
    return `It's already set for that time. ${confirmation(previous.text, seconds)}`;
  }
  await scheduleReminder(previous.text, seconds);
  console.log("[OfflineMate] Reminder moved:", previous.due.toISOString(), "->", due.toISOString());
  // No late warning again: it was shown when the reminder was set.
  return `Changed. ${confirmation(previous.text, seconds)}`;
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
    await scheduleReminder(text, remaining);
    console.log("[OfflineMate] Reminder scheduled in", remaining, "seconds:", text);
    // After the reminder is set, so it exists whatever they choose. If they turn the permission on,
    // `modules/reminder-alarms` makes this reminder exact too.
    const warning = await lateWarning();
    // A full sentence, because chat shows it as-is when the model can't phrase a confirmation.
    return { ok: true, message: `${confirmation(text, remaining)}${warning}` };
  },
};

