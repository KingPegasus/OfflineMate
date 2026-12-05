type Kind = "time" | "weekday" | "dayMonth" | "full" | "fullWithTime";

const OPTIONS: Record<Kind, Intl.DateTimeFormatOptions> = {
  time: { hour: "numeric", minute: "2-digit" },
  weekday: { weekday: "short" },
  dayMonth: { day: "numeric", month: "short" },
  full: { day: "numeric", month: "short", year: "numeric" },
  fullWithTime: { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" },
};

let formatters: Partial<Record<Kind, Intl.DateTimeFormat>> = {};
let formatterOffset: number | null = null;

/**
 * Formatters are reused, because `toLocaleString()` may make a new one each time, and the chat list formats
 * every row. A formatter keeps its time zone, so new ones are made when the phone's UTC offset changes.
 */
function format(kind: Kind, time: number): string {
  const offset = new Date().getTimezoneOffset();
  if (offset !== formatterOffset) {
    formatterOffset = offset;
    formatters = {};
  }
  const formatter = (formatters[kind] ??= new Intl.DateTimeFormat(undefined, OPTIONS[kind]));
  return formatter.format(time);
}

function startOfDay(time: number): number {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * When a chat was last used, the way messaging apps show it: "11:10 PM" today, then "Yesterday", the
 * weekday in the last week ("Thu"), "3 Dec" this year and "3 Dec 2025" before that. The month is always a
 * word, because "12/3/2026" is 3 December in the US and 12 March in most other places. The order of day
 * and month, and 12- or 24-hour time, follow the phone.
 */
export function formatChatTime(time: number, now: number = Date.now()): string {
  const today = startOfDay(now);
  const day = startOfDay(time);
  // Whole days between them; rounding absorbs the 23- and 25-hour days when clocks change.
  const daysAgo = Math.round((today - day) / 86_400_000);
  if (daysAgo === 0) return format("time", time);
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo > 1 && daysAgo < 7) return format("weekday", time);
  // Later than today happens only if the phone's clock was wrong, so show the whole date.
  if (daysAgo > 0 && new Date(time).getFullYear() === new Date(now).getFullYear()) {
    return format("dayMonth", time);
  }
  return format("full", time);
}

/** The whole date and time, with the month as a word and no seconds: "3 Dec 2026, 11:10 PM". */
export function formatFullTime(time: number): string {
  return format("fullWithTime", time);
}
