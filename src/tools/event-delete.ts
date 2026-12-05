import type { MessageLink } from "@/types/assistant";

/**
 * Requests to delete a calendar event. OfflineMate can add and move events but not delete them, so the app answers
 * itself. Before, the model wrote "I'm sorry, I don't have a tool to remove appointments…" and offered to "update
 * something else", which it can't do either (S23, 0.15.0 testing).
 */

const DELETE_WORDS = /\b(?:cancel|delete|remove|erase|get rid of|take off|clear)\b/;
const EVENT_WORDS = /\b(?:calend[ae]rs?|events?|appointments?|appts?|meetings?)\b/;
/** Other things that can be deleted, or asked about, with the same words. */
const NOT_AN_EVENT = /\b(?:reminders?|remind me|notes?|memor(?:y|ies)|chats?|alarms?|photos?|messages?)\b/;
/**
 * Adding one, before the delete word: "Add a meeting to cancel the contract", "Book an appointment to remove my
 * stitches". "Delete the event I made" is still a delete.
 */
const ADDING = /\b(?:add|create|book|schedule|make|set|put|new)\b/;
/** Right after an event was added or moved: "Remove it", "Delete that one". */
const REFERS_BACK = /\b(?:it|that|this|that one|this one)\b/;

export function asksToDeleteEvent(message: string, afterEventReply = false): boolean {
  const t = message.trim().toLowerCase().replace(/[‘’]/g, "'");
  const del = DELETE_WORDS.exec(t);
  if (!del || NOT_AN_EVENT.test(t) || ADDING.test(t.slice(0, del.index))) return false;
  // "How do I delete an event in Google Calendar?" is a question for the model.
  if (/^(?:how|why|what|when|where|who)\b/.test(t)) return false;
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
