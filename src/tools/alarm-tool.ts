import { Platform } from "react-native";
import type { Tool } from "@/tools/tool-registry";
import { parseAlarmTime, extractAlarmMessage, nextAlarmDate } from "@/tools/alarm-parser";
import { describeReminderTime } from "@/tools/reminder-parser";
import { isIosAlarmKitAvailable, requestIosAlarmAuthorization, scheduleIosAlarm } from "@/native/ios-alarms";
import { waitingForUser } from "@/utils/user-wait";

/** Expo wraps native errors as "Calling the 'x' function has failed\n→ Caused by: <reason>"; keep the reason. */
function nativeErrorReason(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : "";
  const reason = raw.split(/Caused by:\s*/).pop()?.trim() || fallback;
  return reason.replace(/\.$/, "");
}

const RECURRING_NOTE =
  " It rings once: repeating alarms aren't available yet. For a repeating nudge, try \"Remind me every weekday at 9\".";

function reminderFallback(hour: number, minutes: number, message: string): string {
  return ` Try "Remind me at ${hour}:${minutes.toString().padStart(2, "0")} to ${message}" instead.`;
}

/** "2:00 AM" (or "02:00" where the phone uses a 24-hour clock), like the phone's own clock. */
export function formatClockTime(hour: number, minutes: number): string {
  return new Date(2000, 0, 1, hour, minutes).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "today", "tomorrow" or "Fri, Dec 4". */
function dayName(day: Date, now: Date): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded, because the day the clocks change is 23 or 25 hours long.
  const ahead = Math.round((midnight(day) - midnight(now)) / 86_400_000);
  if (ahead === 0) return "today";
  if (ahead === 1) return "tomorrow";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(day);
}

/** ": go running" for a named alarm; just a full stop for the default "Alarm" label. */
function alarmLabelSuffix(message: string): string {
  return message && message.trim().toLowerCase() !== "alarm" ? `: ${message}.` : ".";
}

export const setAlarmTool: Tool = {
  name: "alarms.set",
  description: "Set a native alarm. Android: system AlarmClock. iOS 26+: AlarmKit.",
  keywords: ["alarm", "set alarm", "set an alarm", "wake me"],
  params: { optional: ["title", "hour", "minutes", "message"] },
  execute: async (params) => {
    const isAndroid = Platform.OS === "android";
    if (!isAndroid && !(Platform.OS === "ios" && isIosAlarmKitAvailable())) {
      return {
        ok: false,
        message:
          Platform.OS === "ios"
            ? "Alarms need iOS 26 or newer. On this iPhone, try \"Remind me at 7am to wake up\" instead."
            : "Native alarms are available on Android. On this device, try \"Remind me at 7am to wake up\" instead.",
        errorCode: "UNKNOWN",
      };
    }
    const sourceText = (params.text || params.query || "").trim();
    const parsed = parseAlarmTime(sourceText);
    const explicitHour = params.hour ? parseInt(params.hour, 10) : NaN;
    const explicitMinutes = params.minutes ? parseInt(params.minutes, 10) : NaN;
    let hour: number;
    let minutes: number;
    // A relative time ("in 2 minutes") comes from the text: the planner can't know the current time.
    if (!parsed?.exact && !Number.isNaN(explicitHour) && !Number.isNaN(explicitMinutes)) {
      hour = Math.max(0, Math.min(23, explicitHour));
      minutes = Math.max(0, Math.min(59, explicitMinutes));
    } else if (parsed) {
      hour = parsed.hour;
      minutes = parsed.minutes;
      // Android: days aren't passed on, expo-alarm has known bug with EXTRA_DAYS causing rejection (gh#6).
      // One-time alarms (hour+minutes only) work reliably across devices.
    } else {
      return {
        ok: false,
        message: "Could not parse alarm time. Try \"7am\", \"tomorrow at 8:30\", or \"every weekday at 9\".",
        errorCode: "PARSE_FAILURE",
      };
    }
    const message =
      params.title?.trim() || params.message?.trim() || extractAlarmMessage(sourceText) || "Alarm";
    // The day comes from the text even when the planner passed explicit hour/minutes ("tomorrow at 9pm").
    // Only "every …"/"daily"/weekday phrases are recurring; "tomorrow at 8" also sets one day, but it's one-time.
    const days = parsed?.days;
    const recurring = Boolean(parsed?.recurring);
    const recurringNote = recurring ? RECURRING_NOTE : "";

    if (!isAndroid) {
      // iOS 26+: AlarmKit takes an exact date, so resolve "7am" / "tomorrow at 8" to the next occurrence.
      // Ask first: shows the system prompt the first time, then returns the saved choice.
      let authorization: Awaited<ReturnType<typeof requestIosAlarmAuthorization>>;
      try {
        authorization = await waitingForUser(requestIosAlarmAuthorization());
      } catch (e) {
        // Not a "permission off" case: the toggle may already be on, so don't send the user to Settings.
        console.warn("[OfflineMate] Alarm permission check failed:", e);
        return {
          ok: false,
          message: `Could not check alarm permission: ${nativeErrorReason(e, "unknown error")}.${reminderFallback(hour, minutes, message)}`,
          errorCode: "UNKNOWN",
          retryable: true,
        };
      }
      if (authorization !== "authorized") {
        return {
          ok: false,
          message:
            // "the iPhone Settings app", not "Settings": OfflineMate has its own Settings tab.
            "Alarms are turned off for OfflineMate. To turn them on, open the iPhone Settings app (not the Settings tab in OfflineMate), go to Apps > OfflineMate and switch on Alarms, then ask again." +
            reminderFallback(hour, minutes, message),
          errorCode: "PERMISSION_DENIED",
        };
      }
      const now = new Date();
      // AlarmKit takes seconds, so a relative time rings exactly when asked.
      const when =
        parsed?.exact && parsed.date && parsed.date > now
          ? parsed.date
          : nextAlarmDate({ hour, minutes, days, recurring, date: parsed?.date }, now);
      try {
        await scheduleIosAlarm(when, message);
        const phrase = describeReminderTime((when.getTime() - now.getTime()) / 1000, now);
        const lead = phrase.startsWith("in ") ? `Alarm set to ring ${phrase}` : `Alarm set for ${phrase}`;
        return { ok: true, message: `${lead}${alarmLabelSuffix(message)}${recurringNote}` };
      } catch (e) {
        const errMsg = nativeErrorReason(e, "Failed to set alarm");
        return {
          ok: false,
          message: `Could not set alarm: ${errMsg}.${reminderFallback(hour, minutes, message)}`,
          errorCode: "UNKNOWN",
          retryable: true,
        };
      }
    }

    // Android's Clock takes only a time, so a one-time alarm rings the next time it comes round. At
    // 4 AM, "6:30 tomorrow" rang that same morning while the reply only said "6:30 AM" (0.14.0).
    // Don't set one for a day that wasn't asked for: say which day it would be and let the user choose.
    const now = new Date();
    const wanted = nextAlarmDate({ hour, minutes, days, recurring, date: parsed?.date }, now);
    const rings = nextAlarmDate({ hour, minutes }, now);
    const clockTime = formatClockTime(hour, minutes);
    if (wanted.getTime() !== rings.getTime()) {
      return {
        ok: false,
        message:
          `I haven't set an alarm. Your Clock app can only set one for the next ${clockTime}, which is ${dayName(rings, now)}. ` +
          `If that's what you want, say "Wake me up at ${clockTime}". ` +
          `For ${dayName(wanted, now)}, ask again in the 24 hours before it.`,
        errorCode: "UNKNOWN",
      };
    }

    try {
      // expo-alarm is Android-only and calls requireNativeModule("ExpoAlarm") when it is imported,
      // which throws on iOS. A top-level import crashed the iOS app as soon as Chat loaded the
      // tool registry, so load it here, after the Android check.
      const { setAlarm } = await import("expo-alarm");
      await setAlarm({
        hour,
        minutes,
        message,
        vibrate: true,
        // skipUi: false — show Clock UI for reliability; some devices reject skipUi.
        skipUi: false,
      });
      return {
        ok: true,
        message: `Alarm set for ${dayName(rings, now)} at ${clockTime}${alarmLabelSuffix(message)}${recurringNote}`,
      };
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : "Failed to set alarm.";
      return {
        ok: false,
        message: `Could not set alarm: ${errMsg}.${reminderFallback(hour, minutes, message)}`,
        errorCode: "UNKNOWN",
        retryable: true,
      };
    }
  },
};
