import { reminderCorrection } from "@/tools/reminder-parser";
import type { MessageLink } from "@/types/assistant";

/**
 * Requests to delete a calendar event. OfflineMate can add and move events but not delete them, so the app answers
 * itself. Before, the model wrote "I'm sorry, I don't have a tool to remove appointments…" and offered to "update
 * something else", which it can't do either (S23, 0.15.0 testing).
 */

/**
 * A delete command: the message starts with the delete word, after an optional "please", "can you" or "I want to".
 * "Explain how to remove…", "Write an email to cancel the meeting" and "Is it rude to cancel a meeting?" are for
 * the model.
 */
const DELETE_COMMAND = new RegExp(
  String.raw`^(?:(?:please|pls|hey|ok|okay|now|also|and|so|actually|no|oh)[,!]?\s+)*` +
    String.raw`(?:(?:can|could|would|will)\s+you\s+|i\s+(?:want|need|would\s+like|'d\s+like)\s+(?:you\s+)?to\s+)?` +
    String.raw`(?:please\s+)?(?:cancel|delete|remove|erase|get\s+rid\s+of|take\s+off|clear)\b`,
);
const EVENT_WORDS = /\b(?:calend[ae]rs?|events?|appointments?|appts?|meetings?)\b/;
/** Other things that can be deleted, or asked about, with the same words. */
const NOT_AN_EVENT = /\b(?:reminders?|remind me|notes?|memor(?:y|ies)|chats?|alarms?|photos?|messages?)\b/;
/** Advice, writing and code: "I need to cancel my appointment, what should I say?", "Remove the event listener". */
const NOT_A_REQUEST = /\b(?:should|email|letter|text|write|draft|listeners?|handlers?|emitters?|javascript|code)\b/;
/** Right after an event was added or moved: "Remove it", "Delete that one". */
const REFERS_BACK = /\b(?:it|that|this|that one|this one)\b/;

/** "Cancel that,", "No, delete it." at the start: what follows may be a new time. */
const CANCEL_THAT = /^.*?\b(?:cancel|delete|remove|erase|scrap)\s+(?:that|it|this)\b[\s,.!;:-]*/;

/**
 * "Cancel that, make it 4 pm" and "No, cancel that. I said Tuesday": "cancel that" followed by a new time or day.
 * Only what comes after "cancel that" counts: "Delete the 4pm appointment" names the event to delete, and treating
 * its time as a correction moved the event just added to 4 pm.
 */
function isCorrection(t: string): boolean {
  const rest = t.replace(CANCEL_THAT, "");
  return rest !== t && rest.length > 0 && reminderCorrection(rest) !== null;
}

/**
 * `afterEventReply`: the last reply added or moved an event. A message there that names a new time or day
 * ("Cancel that, make it 4 pm") is a correction, which moves the event (`moveLastEvent`), so it isn't a delete.
 */
export function asksToDeleteEvent(message: string, afterEventReply = false): boolean {
  const t = message.trim().toLowerCase().replace(/[‘’]/g, "'");
  if (!DELETE_COMMAND.test(t) || NOT_AN_EVENT.test(t) || NOT_A_REQUEST.test(t)) return false;
  if (afterEventReply && isCorrection(t)) return false;
  const words = t.split(/\s+/).length;
  if (EVENT_WORDS.test(t)) return words <= 16;
  return afterEventReply && REFERS_BACK.test(t) && words <= 8;
}

/** A Calendar button's address. The app opens the calendar app itself (`src/native/calendar-app.ts`). */
export const CALENDAR_APP_URL = "calendar:";

export function isCalendarAppUrl(url: string): boolean {
  return url === CALENDAR_APP_URL;
}

export const CALENDAR_BUTTON: MessageLink = { label: "Open Calendar", url: CALENDAR_APP_URL, kind: "calendar" };

/** The title in 'Added "Dentist appointment" on …', if the event was just added or moved. */
export function eventDeleteReply(title?: string | null): string {
  const what = title ? `"${title}"` : "it";
  return `I can't delete calendar events. To remove ${what}, open your Calendar app and delete it there.`;
}
