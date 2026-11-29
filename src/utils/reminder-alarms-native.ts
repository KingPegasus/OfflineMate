import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { attachReminderAlarms, type ReminderAlarmsNative } from "@/utils/reminder-alarms";

/** Connects `modules/reminder-alarms`. Call once at app start, before `restoreReminders()`. */
export function attachReminderAlarmsModule() {
  if (Platform.OS !== "android") return;
  attachReminderAlarms(requireOptionalNativeModule<ReminderAlarmsNative>("ReminderAlarms"));
}
