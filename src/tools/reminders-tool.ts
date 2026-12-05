import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import type { Tool } from "@/tools/tool-registry";
import { permissionOffMessage } from "@/tools/permission-message";
import {
  correctedDueDate,
  describeReminderTime,
  reminderCorrection,
  isPastTimeToday,
  mentionedWhen,
  resolveReminderSeconds,
  resolveReminderText,
} from "@/tools/reminder-parser";
import { toolConversation } from "@/tools/tool-context";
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

type ScheduledReminder = { id: string; text: string; due: number | null };

/** OfflineMate's reminders still to come, soonest first: the order the list shows and "delete reminder 2" counts in. */
async function upcomingReminders(): Promise<ScheduledReminder[]> {
  return (await Notifications.getAllScheduledNotificationsAsync())
    .filter((r) => r.content.title === REMINDER_TITLE)
    .map((r) => ({ id: r.identifier, text: r.content.body || "Reminder", due: dueTime(r) }))
    .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
}

/**
 * "Tomorrow at 9:00 AM" to start a line; `midSentence` keeps it "tomorrow at 9:00 AM". One that's due but hasn't gone
 * off yet (Android can show reminders late) is "Due at 10:00 AM (late)", not "In 1 second".
 */
function describeDue(due: number | null, now: Date, midSentence = false): string {
  if (!due) return midSentence ? "a time not known" : "Time not known";
  const when =
    due < now.getTime() - 60000
      ? `due at ${new Date(due).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} (late)`
      : describeReminderTime(Math.max(1, Math.round((due - now.getTime()) / 1000)), now);
  return midSentence ? when : `${when[0].toUpperCase()}${when.slice(1)}`;
}

/** After "the reminder": "for Sat, Dec 5 at 10:00 AM", "due in 20 minutes" (not "for in 20 minutes"), "due at…". */
function forDue(due: number | null, now: Date): string {
  const when = describeDue(due, now, true);
  if (when.startsWith("due ")) return when;
  return when.startsWith("in ") ? `due ${when}` : `for ${when}`;
}

/** The start of the app's replies that set or change a reminder, which a correction or "cancel that" can follow. */
export const REMINDER_REPLY = /^(?:Changed\. |It's already set for that time\. |That reminder is already set\. )?Reminder set\b/;

/** "1. Sat, Dec 5 at 10:00 AM: go to the bookshop", numbered so "delete reminder 1" can name it. */
function numberedLines(reminders: ScheduledReminder[], now: Date, numbers?: number[]): string {
  const lines = reminders
    .slice(0, MAX_LISTED)
    .map((r, i) => `${numbers?.[i] ?? i + 1}. ${describeDue(r.due, now)}: ${r.text}`);
  const more = reminders.length > MAX_LISTED ? `\n…and ${reminders.length - MAX_LISTED} more.` : "";
  return `${lines.join("\n")}${more}`;
}

/** The app's answer to "What reminders do I have?": every reminder still to come, soonest first. */
export async function listReminders(now: Date = new Date(), chat: string | null = toolConversation()): Promise<string> {
  const reminders = await upcomingReminders();
  if (reminders.length === 0) return 'You have no reminders set. To set one, say for example "Remind me tomorrow at 9 am to call the bank."';
  const count = reminders.length === 1 ? "You have 1 reminder:" : `You have ${reminders.length} reminders:`;
  const hint = reminders.length === 1 ? 'To delete it, say "delete reminder 1".' : 'To delete one, say for example "delete reminder 1".';
  shownIn.set(chat, { ids: reminders.map((r) => r.id), matched: null });
  return `${count}\n${numberedLines(reminders, now)}\n${hint}`;
}

/**
 * The order of the list last shown in each chat, so "delete reminder 2" means the second one the user read there, even
 * if one has gone off since; and the ones a "2 reminders match" reply listed, for "delete all these reminders". Kept
 * per chat: one chat's list mustn't decide what another chat's "delete all these" deletes (found reviewing 0.15.0).
 */
const shownIn = new Map<string | null, { ids: string[]; matched: string[] | null }>();

const DELETE_WORDS = /\b(?:cancel|delete|remove|clear|erase|get rid of|turn off|stop)\b/;

/** "Delete reminder 2", "cancel my Saturday reminder", "remove all reminders", "cancel that reminder". */
export function asksToDeleteReminder(message: string): boolean {
  const t = message.trim().toLowerCase();
  if (!/\breminders?\b/.test(t) || !DELETE_WORDS.test(t) || /\bremind me\b/.test(t)) return false;
  // Setting one: "Set a reminder to cancel my gym membership", "Add a reminder for 5 pm: clear the desk".
  if (/\b(?:set|add|create|make|schedule)\b[^.?!]*\breminders?\b/.test(t)) return false;
  return t.split(/\s+/).length <= 16;
}

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};

/**
 * "reminder 2", "reminder number 2", "#2", "the second reminder", "2nd one". Not "the reminder at 10", "the first aid
 * reminder" or "the reminder for the second of January".
 */
function reminderNumber(t: string): number | null {
  const digit =
    t.match(/\breminders?\s+(?:number\s+|no\.?\s*|#)?(\d{1,2})(?!\s*(?::|\d|a\.?m|p\.?m|o'?clock|st|nd|rd|th))\b/) ??
    t.match(/(?:#|\bnumber\s+|\bno\.\s*)(\d{1,2})\b/) ??
    t.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+(?:one|reminder)\b/);
  if (digit) return Number(digit[1]);
  const word = t.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+(?:one|reminder)\b/);
  return word ? ORDINALS[word[1]] : null;
}

const FILLER = new Set(
  "a an the my me all any every please can you could would will i i'd like want to for of on at in that this these those it one ones them reminder reminders and from about with is are was cancel delete remove clear erase get rid turn off stop set which today tomorrow am pm says said saying called named what your do have just now please ok okay no yes there".split(
    " ",
  ),
);

/** The words left after the command, day and time: what the reminder is about ("go to the bookshop" → bookshop). */
function topicWords(t: string): string[] {
  return t
    .replace(/\b\d{1,2}(?::\d{2})?(?:st|nd|rd|th)?\s*(?:a\.?m\.?|p\.?m\.?|o'?clock)?/g, " ")
    // Days, months and times of day: `mentionedWhen` matches those against when it's due.
    .replace(/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|noon|midnight|morning|evening|afternoon|night|tonight|week|next|this)\b/g, " ")
    .replace(/\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/g, " ")
    .split(/[^a-z0-9']+/)
    .map((w) => w.replace(/'s$/, ""))
    .filter((w) => w.length > 1 && !FILLER.has(w) && !(w in ORDINALS));
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

async function cancelAll(reminders: ScheduledReminder[]): Promise<void> {
  for (const r of reminders) {
    await Notifications.cancelScheduledNotificationAsync(r.id);
    for (const [chat, last] of lastReminders) if (last.id === r.id) lastReminders.delete(chat);
  }
}

/**
 * Deletes the reminder a message names and says which. By its number in the list, by what it says, by its day or
 * time, "it" or "that" for the one just set, or all of them (after `confirmAll` says yes). When more than one
 * matches, nothing is deleted and the reply lists them by number.
 *
 * "Cancel that reminder" means the one just set only when `context` says this chat's previous reply set it
 * (`afterReminderReply`) in this chat; otherwise it asks which, so "delete a reminder" never deletes one unasked.
 */
export async function deleteReminders(
  message: string,
  confirmAll: (count: number) => Promise<boolean>,
  now: Date = new Date(),
  context: { conversationId?: string | null; afterReminderReply?: boolean } = {},
): Promise<string> {
  const t = message.trim().toLowerCase();
  const chat = context.conversationId ?? null;
  let shown = shownIn.get(chat) ?? null;
  const show = (list: { ids: string[]; matched: string[] | null }) => {
    shown = list;
    shownIn.set(chat, list);
  };
  const reminders = await upcomingReminders();
  if (reminders.length === 0) return "You have no reminders to delete.";
  const deleted = (list: ScheduledReminder[]) =>
    list.length === 1
      ? `Deleted the reminder ${forDue(list[0].due, now)}: ${list[0].text}`
      : `Deleted ${list.length} reminders`;
  const remaining = (left: number) =>
    left === 0 ? " You have no reminders left." : left === 1 ? " You have 1 reminder left." : ` You have ${left} reminders left.`;

  const youHave = () => {
    show({ ids: reminders.map((r) => r.id), matched: null });
    return `You have ${reminders.length === 1 ? "1 reminder" : `${reminders.length} reminders`}:\n${numberedLines(reminders, now)}`;
  };

  const number = reminderNumber(t);
  if (number !== null) {
    // Counted in the list the user read. One that has gone off since isn't swapped for the next one along.
    const id = shown ? shown.ids[number - 1] : reminders[number - 1]?.id;
    const chosen = id ? reminders.find((r) => r.id === id) : undefined;
    if (!chosen) {
      const why = id ? `Reminder ${number} isn't set any more.` : `There's no reminder ${number}.`;
      return `${why} ${youHave()}`;
    }
    await cancelAll([chosen]);
    return `${deleted([chosen])}.${remaining(reminders.length - 1)}`;
  }

  // "Delete all these reminders" after a "2 reminders match" reply.
  // "These" with no list shown in this chat: don't guess (it would have deleted all of them).
  if (/\b(?:these|those)\b/.test(t) && !shown) {
    return `Which ones? ${youHave()}\nSay for example "delete reminder 1", or "delete all reminders".`;
  }
  const these = /\b(?:these|those|them|both)\b/.test(t) && shown?.matched;
  if (these) {
    const listed = reminders.filter((r) => shown?.matched?.includes(r.id));
    if (listed.length === 0) return `Those reminders aren't set any more. ${youHave()}`;
    if (listed.length > 1 && !(await confirmAll(listed.length))) return "Nothing was deleted.";
    await cancelAll(listed);
    show({ ...shown!, matched: null });
    return `${deleted(listed)}.${remaining(reminders.length - listed.length)}`;
  }

  // Narrow down by day, time and topic; whatever isn't said doesn't narrow anything.
  const when = mentionedWhen(t, now);
  const topic = topicWords(t);
  let matches = reminders.filter((r) => {
    if (when && r.due === null) return false;
    const due = r.due === null ? null : new Date(r.due);
    if (when?.day && due && !sameDay(due, when.day)) return false;
    if (when?.hour != null && due && (due.getHours() !== when.hour || due.getMinutes() !== when.minute)) return false;
    const text = r.text.toLowerCase();
    return topic.every((w) => text.includes(w.replace(/s$/, "")));
  });
  const narrowed = Boolean(when) || topic.length > 0;
  // "Delete all reminders", or a plural that's narrowed down ("delete Sunday's reminders"). A bare plural, as in
  // "delete one of my reminders", asks which.
  const all = /\b(?:all|every|everything|both)\b/.test(t) || (narrowed && /\breminders\b/.test(t));

  if (!narrowed && !all) {
    // "Cancel that reminder" / "delete it" just after setting one; or the only one there is.
    const justSet =
      context.afterReminderReply === true && !/\breminders\b/.test(t) ? lastReminders.get(context.conversationId ?? null) : undefined;
    const last = justSet ? reminders.find((r) => r.id === justSet.id) : undefined;
    if (last) matches = [last];
    else if (reminders.length === 1) matches = reminders;
    else return `Which one? ${youHave()}\nSay for example "delete reminder 1", or "delete all reminders".`;
  }
  if (matches.length === 0) return `I couldn't find that reminder, so nothing was deleted. ${youHave()}`;
  // The same reminder set twice is one reminder to the user.
  const sameOne = matches.every(
    (r) => r.text.toLowerCase() === matches[0].text.toLowerCase() && Math.abs((r.due ?? 0) - (matches[0].due ?? 0)) < 60000,
  );
  if (matches.length > 1 && !all && !sameOne) {
    const numbers = matches.map((m) => reminders.indexOf(m) + 1);
    show({ ids: reminders.map((r) => r.id), matched: matches.map((m) => m.id) });
    return `${matches.length} reminders match:\n${numberedLines(matches, now, numbers)}\nSay which one, for example "delete reminder ${numbers[0]}", or "delete all these reminders".`;
  }
  // Copies of one reminder are what was asked for; several different ones get a dialog first.
  if (matches.length > 1 && !sameOne && !(await confirmAll(matches.length))) return "Nothing was deleted.";
  await cancelAll(matches);
  const note = matches.length > 1 && sameOne ? ` (${matches.length} copies of the same reminder)` : "";
  const reply = matches.length > 1 && sameOne ? `Deleted the reminder ${forDue(matches[0].due, now)}: ${matches[0].text}${note}` : deleted(matches);
  console.log("[OfflineMate] Reminders deleted:", matches.length);
  return `${reply}.${remaining(reminders.length - matches.length)}`;
}

/** A scheduled reminder with the same words due within a minute of `due`, or null (also when they can't be read). */
async function sameReminder(text: string, due: number): Promise<ScheduledReminder | null> {
  try {
    const words = text.trim().toLowerCase();
    return (
      (await upcomingReminders()).find(
        (r) => r.text.trim().toLowerCase() === words && r.due !== null && Math.abs(r.due - due) < 60000,
      ) ?? null
    );
  } catch (err) {
    console.warn("[OfflineMate] Couldn't check for the same reminder:", err);
    return null;
  }
}

/**
 * The reminder set last in each chat in this run of the app, so "I said 10 am" there moves that chat's own reminder,
 * even after another chat set one (before, it asked for the whole reminder again).
 */
const lastReminders = new Map<string | null, { id: string; text: string; due: Date }>();

/** Forgets every chat's last reminder (tests). */
export function forgetLastReminders(): void {
  lastReminders.clear();
}

async function scheduleReminder(text: string, seconds: number, chat: string | null = toolConversation()): Promise<void> {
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
  lastReminders.set(chat, { id, text, due: remembered });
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
export async function changeLastReminder(message: string, conversationId: string | null = null): Promise<string | null> {
  const when = reminderCorrection(message);
  const previous = lastReminders.get(conversationId);
  if (!when || !previous) return null;
  const due = correctedDueDate(when, previous.due);
  if (!due) return `That time is already over, so the reminder wasn't changed. Say a later time, like "Saturday at 10 am".`;
  const seconds = Math.max(1, Math.round((due.getTime() - Date.now()) / 1000));
  // Before cancelling: the same time again keeps the reminder as it is (it was cancelled and never set again).
  if (Math.abs(due.getTime() - previous.due.getTime()) < 60000) {
    return `It's already set for that time. ${confirmation(previous.text, seconds)}`;
  }
  await Notifications.cancelScheduledNotificationAsync(previous.id).catch((err: unknown) => {
    console.warn("[OfflineMate] Couldn't cancel the earlier reminder:", err);
  });
  await scheduleReminder(previous.text, seconds, conversationId);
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
    // The same reminder already set: asking again (a slow reply, a "took too long" that had worked, a plan with the
    // step twice) set it twice.
    const same = await sameReminder(text, Date.now() + remaining * 1000);
    if (same) {
      lastReminders.set(toolConversation(), {
        id: same.id,
        text: same.text,
        due: new Date(Math.round((same.due ?? 0) / 60000) * 60000),
      });
      console.log("[OfflineMate] Reminder already set, not set again:", text);
      return { ok: true, message: `That reminder is already set. ${confirmation(text, remaining)}` };
    }
    await scheduleReminder(text, remaining);
    console.log("[OfflineMate] Reminder scheduled in", remaining, "seconds:", text);
    // After the reminder is set, so it exists whatever they choose. If they turn the permission on,
    // `modules/reminder-alarms` makes this reminder exact too.
    const warning = await lateWarning();
    // A full sentence, because chat shows it as-is when the model can't phrase a confirmation.
    return { ok: true, message: `${confirmation(text, remaining)}${warning}` };
  },
};

