import { requireOptionalNativeModule } from "expo";
import { Linking, Platform } from "react-native";

interface OfflineMateCalendarApp {
  open(): boolean;
}

/** The local calendar-app module (`modules/calendar-app`). Android only; missing on iOS and in tests. */
const native = requireOptionalNativeModule<OfflineMateCalendarApp>("OfflineMateCalendarApp");

/** Seconds between 1970 and 2001, where iOS's calshow: counts from. */
const IOS_EPOCH_MS = 978_307_200_000;

/** Opens the phone's calendar app at today. False if it couldn't. */
export async function openCalendarApp(now: Date = new Date()): Promise<boolean> {
  if (Platform.OS === "ios") {
    try {
      await Linking.openURL(`calshow:${Math.floor((now.getTime() - IOS_EPOCH_MS) / 1000)}`);
      return true;
    } catch {
      return false;
    }
  }
  try {
    return native?.open() ?? false;
  } catch {
    return false;
  }
}
