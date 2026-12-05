import * as chrono from "chrono-node";

function parseNumeric(value?: string): number | null {
  if (!value) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return Math.floor(numeric);
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
};

function parseFlexibleNumber(value?: string): number | null {
  if (!value) return null;
  const direct = parseNumeric(value);
  if (direct) return direct;
  const normalized = value.trim().toLowerCase().replace(/-/g, " ");
  if (!normalized) return null;
  if (NUMBER_WORDS[normalized]) return NUMBER_WORDS[normalized];

  const parts = normalized.split(/\s+/);
  if (parts.length === 2 && NUMBER_WORDS[parts[0]] && NUMBER_WORDS[parts[1]]) {
    return NUMBER_WORDS[parts[0]] + NUMBER_WORDS[parts[1]];
  }
  return null;
}

/** A clock time: "at 9", "9 AM", "9:30pm", "21:30", "noon", "midnight". */
const TIME_OF_DAY =
  /\b(?:at\s+\d{1,2}(?::\d{2})?|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|\d{1,2}:\d{2}|noon|midnight)(?=\W|$)/i;

/**
 * When the reminder is due, for text with a clock time. The day and time can be apart, as in "reminder for Saturday
 * to go to the bookshop at 10 a.m.": chrono then finds two dates and `parseDate` keeps the first (Saturday at noon),
 * so the day comes from one and the time from the other.
 */
export function dueDateWithTime(text: string, ref: Date = new Date()): Date | null {
  const results = chrono.parse(text, ref, { forwardDate: true });
  const timed = results.find((r) => r.start.isCertain("hour"));
  if (!timed) return null;
  const hasDay = (r: chrono.ParsedResult) =>
    r.start.isCertain("weekday") || r.start.isCertain("day") || r.start.isCertain("month");
  const dated = results.find((r) => r !== timed && hasDay(r));
  if (hasDay(timed) || !dated) return timed.start.date();
  const due = dated.start.date();
  due.setHours(timed.start.get("hour") ?? 0, timed.start.get("minute") ?? 0, 0, 0);
  // "Saturday … at 10" said on a Saturday after 10 means next Saturday.
  if (due.getTime() <= ref.getTime() && dated.start.isCertain("weekday") && !dated.start.isCertain("day")) {
    due.setDate(due.getDate() + 7);
  }
  return due;
}

function secondsUntil(due: Date | null, ref: Date): number | null {
  if (!due) return null;
  // Round up so "at 9 AM" fires at 9:00, not 8:59:59.
  const seconds = Math.ceil((due.getTime() - ref.getTime()) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function parseSecondsWithChrono(text: string): number | null {
  const ref = new Date();
  const parsed = chrono.parseDate(text, ref, { forwardDate: true });
  if (!parsed) return null;
  // Round up so "at 9 AM" fires at 9:00, not 8:59:59.
  const seconds = Math.ceil((parsed.getTime() - ref.getTime()) / 1000);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return seconds;
}

/** Return 0 when no duration could be parsed (caller should not schedule). */
export function resolveReminderSeconds(explicitSeconds?: string, naturalLanguage?: string): number {
  const direct = parseNumeric(explicitSeconds);
  if (direct) return direct;
  const text = (naturalLanguage ?? "").toLowerCase();
  // Explicit "in N unit" / "after N unit"
  const match = text.match(
    /\b(?:in|after)\s+((?:\d+)|(?:[a-z-]+))\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\b/i,
  );
  if (match) {
    const value = parseFlexibleNumber(match[1]);
    const unit = match[2].toLowerCase();
    if (value && Number.isFinite(value) && value > 0) {
      if (unit.startsWith("d")) return value * 86400;
      if (unit.startsWith("h")) return value * 3600;
      if (unit.startsWith("m")) return value * 60;
      return value;
    }
  }
  // A clock time ("tomorrow at 9 AM", "tonight at 8pm", "Friday 14:30") wins over the flat offsets below.
  if (TIME_OF_DAY.test(text)) {
    const ref = new Date();
    const atTime = secondsUntil(dueDateWithTime(text, ref), ref);
    if (atTime) return atTime;
  }
  // Relative phrases without a clock time: "tomorrow (same time)", "next day"
  if (/\b(?:tomorrow|same time|next day|in a day)\b/i.test(text)) return 86400; // ~24h
  if (/\b(?:tonight|this evening)\b/i.test(text)) return 43200; // ~12h

  // Robust natural-language fallback (e.g. "in two minutes", "after half an hour", "next monday at 9")
  const chronoSeconds = parseSecondsWithChrono(text);
  if (chronoSeconds) return chronoSeconds;

  // Unknown: don't default to 60s; caller should ask user to specify
  return 0;
}

/** "today at 5 PM" after 5 PM: the user named a time today that is already over. */
export function isPastTimeToday(naturalLanguage?: string, now: Date = new Date()): boolean {
  const text = (naturalLanguage ?? "").toLowerCase();
  if (!/\btoday\b/.test(text) || !TIME_OF_DAY.test(text)) return false;
  const parsed = chrono.parseDate(text, now);
  return !!parsed && parsed.getTime() <= now.getTime();
}

const WEEKDAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun";

/** Strip trailing time phrases so the reminder body is just the action (no "in 5 mins" or "tomorrow same time"). */
function stripTrailingTime(text: string): string {
  return text
    .replace(
      /\s+(?:in|after)\s+(?:(?:\d+)|(?:[a-z-]+))\s*(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\.?\s*$/i,
      "",
    )
    // "... at 9 AM", "... tomorrow at 9", "... tonight at 8pm" (needs "at" or am/pm, so "call 911" is kept)
    .replace(
      /\s+(?:(?:today|tomorrow|tonight)\s+)?(?:at\s+\d{1,2}(?::\d{2})?(?:\s*(?:a\.?m\.?|p\.?m\.?))?|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))\.?\s*$/i,
      "",
    )
    .replace(/\s+(?:tomorrow(?:\s+(?:same\s+time|morning|evening))?|tonight|same\s+time|next\s+day)\.?\s*$/i, "")
    .trim();
}

const TRAILING_DAY = new RegExp(String.raw`\s+(?:on\s+)?(?:(?:this|next)\s+)?(?:${WEEKDAYS})\.?\s*$`, "i");

/** Time and day words at the end, in either order: "… on Saturday at 10 a.m.", "… at 10 am on Saturday". */
function stripTrailingWhen(text: string): string {
  let current = text;
  for (let i = 0; i < 3; i++) {
    const next = stripTrailingTime(current).replace(TRAILING_DAY, "").trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

export function resolveReminderText(explicitText?: string, queryText?: string): string {
  const source = (explicitText || queryText || "").trim();
  if (!source) return "Reminder";
  // Anything between "remind me" (or "reminder", "set a reminder for Saturday") and the first "to" is timing
  // ("in 5 minutes", "tomorrow at 9 AM", "for Saturday").
  // "Set a reminder for Saturday 10 am: cancel the dentist" puts what to do after a colon instead. Only a colon before
  // any "to" counts, and not a time's own (a digit follows it) or a web address's. "…at 9:30: water the plants"
  // splits at the second colon; the first rule skipped colons after a digit, so the whole sentence was saved
  // (release test R3, Light, 0.15.0). "Remind me to open https://…" and "…re: the invoice" keep the whole task.
  const match =
    source.match(/\b(?:remind me|reminder)\b(?:(?!\bto\b).)*?:(?!\d|\/\/)\s*(.+)$/i) ??
    source.match(/\b(?:remind me|reminder)\b.*?\bto\s+(.+)$/i);
  return stripTrailingWhen((match?.[1] ?? source).trim()) || "Reminder";
}

/** Human wording for when a reminder fires, e.g. "in 10 minutes", "tomorrow at 9:00 AM", "Fri, Nov 13 at 9:00 AM". */
export function describeReminderTime(seconds: number, now: Date = new Date()): string {
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  // Nearest minute, so a reminder computed a moment earlier still reads "9:00" rather than "8:59".
  const when = new Date(Math.round((now.getTime() + seconds * 1000) / 60000) * 60000);
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(when);
  const dayOffset = Math.round(
    (new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86400000,
  );
  if (dayOffset === 0) return `today at ${time}`;
  if (dayOffset === 1) return `tomorrow at ${time}`;
  const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(when);
  return `${day} at ${time}`;
}


/**
 * A short reply that corrects the reminder just set: "I said 10 am", "no, 10:30", "make it Sunday", "change it to
 * 9 pm". Returns the part that says when, or null. Messages that ask for a new reminder ("remind me…") aren't one.
 */
export function reminderCorrection(message: string): string | null {
  const text = message.trim().replace(/[.!]+$/, "");
  if (!text || /\bremind/i.test(text) || text.split(/\s+/).length > 8) return null;
  const when = text
    .replace(
      /^(?:(?:no|nope|sorry|oops)[,.!]?\s+)?(?:i\s+(?:said|meant|wanted)|i\s+asked\s+for|make\s+(?:it|that)|change\s+(?:it|that)(?:\s+to)?|move\s+(?:it|that)(?:\s+to)?|set\s+(?:it|that)\s+(?:for|to|at)|it\s+should\s+be|should\s+be|it'?s|actually)?\s*/i,
      "",
    )
    .replace(/^(?:for|to)\s+/i, "")
    .replace(/,?\s+not\s+.+$/i, "")
    .trim();
  // Without "I said", "no", "make it"… it must be just a clock time ("10 am"), so "Saturday is fine" isn't a change.
  if (!when || (when === text && !TIME_OF_DAY.test(text))) return null;
  const hasDay = new RegExp(String.raw`\b(?:${WEEKDAYS}|today|tomorrow|tonight)\b`, "i").test(when);
  return TIME_OF_DAY.test(when) || hasDay ? when : null;
}

/**
 * The day and clock time a message names, for picking a reminder: "delete the Saturday reminder", "cancel the one at
 * 10 am". Either can be missing; null when it names neither.
 */
export function mentionedWhen(
  text: string,
  now: Date = new Date(),
): { day: Date | null; hour: number | null; minute: number } | null {
  const results = chrono.parse(text, now, { forwardDate: true });
  const timed = results.find((r) => r.start.isCertain("hour"));
  const dated = results.find(
    (r) => r.start.isCertain("weekday") || r.start.isCertain("day") || r.start.isCertain("month"),
  );
  if (!timed && !dated) return null;
  return {
    day: dated ? dated.start.date() : null,
    hour: timed ? (timed.start.get("hour") ?? 0) : null,
    minute: timed ? (timed.start.get("minute") ?? 0) : 0,
  };
}

/**
 * The new time for a corrected reminder. A time alone keeps the day ("I said 10 am" moves Saturday 12:00 to Saturday
 * 10:00); a day alone keeps the time; both change both. Null if it can't be read or is already over.
 */
export function correctedDueDate(when: string, previousDue: Date, now: Date = new Date()): Date | null {
  const results = chrono.parse(when, now, { forwardDate: true });
  const timed = results.find((r) => r.start.isCertain("hour"));
  const dated = results.find(
    (r) => r.start.isCertain("weekday") || r.start.isCertain("day") || r.start.isCertain("month"),
  );
  if (!timed && !dated) return null;
  const due = dated ? dated.start.date() : new Date(previousDue);
  if (timed) due.setHours(timed.start.get("hour") ?? 0, timed.start.get("minute") ?? 0, 0, 0);
  else due.setHours(previousDue.getHours(), previousDue.getMinutes(), 0, 0);
  // "Make it Saturday" said on a Saturday after that time means next Saturday, as in `dueDateWithTime`.
  if (due.getTime() <= now.getTime() && dated?.start.isCertain("weekday") && !dated.start.isCertain("day")) {
    due.setDate(due.getDate() + 7);
  }
  return due.getTime() > now.getTime() ? due : null;
}
