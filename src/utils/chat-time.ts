let formatter: Intl.DateTimeFormat | null = null;
let formatterOffset: number | null = null;

/**
 * When a chat was last used, in the phone's own format: "12/1/2026, 4:50 PM". The formatter is reused,
 * because `toLocaleString()` may make a new one each time, and the chat list formats every row. A
 * formatter keeps its time zone, so a new one is made when the phone's UTC offset changes.
 */
export function formatChatTime(time: number): string {
  const offset = new Date().getTimezoneOffset();
  if (!formatter || offset !== formatterOffset) {
    formatterOffset = offset;
    formatter = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return formatter.format(time);
}
