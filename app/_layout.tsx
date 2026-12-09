import { Stack } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { AppState, Platform } from "react-native";
import { useKeepAwake } from "expo-keep-awake";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { initExecutorch, isAvailable as executorchAvailable } from "react-native-executorch/legacy";
import { ExpoResourceFetcher } from "react-native-executorch-expo-resource-fetcher/legacy";
import { setAiModelsSupported } from "@/ai/ai-support";
import { attachExecutorchCancel, attachExecutorchDelete } from "@/ai/executorch-download";
import { DownloadOverlay } from "@/components/DownloadOverlay";
import { runMigrations } from "@/db/migrations";
import { registerBackgroundUnload } from "@/utils/performance";
import { restoreReminders } from "@/utils/reminder-alarms";
import { attachReminderAlarmsModule } from "@/utils/reminder-alarms-native";
import { llmEngine } from "@/ai/llm-engine";
import { cleanupStalePartFiles, deleteRemovedModelFiles } from "@/ai/model-manager";
import { attachDownloadKeepAlive } from "@/ai/download-keepalive-native";
import { downloadKeepAlive } from "@/ai/download-keepalive";
import { usePhonePortraitLock } from "@/hooks/usePhonePortraitLock";
import { runWeeklyBackupIfDue } from "@/backup/backup-service";
import { useBackupStore } from "@/stores/backup-store";

initExecutorch({
  resourceFetcher: ExpoResourceFetcher,
});
// Only Android has phones it can't run on (32-bit), so a wrong answer can't block iPhones.
setAiModelsSupported(Platform.OS !== "android" || executorchAvailable);
attachExecutorchCancel((source) => ExpoResourceFetcher.cancelFetching(source));
attachExecutorchDelete((source) => ExpoResourceFetcher.deleteResources(source));

// Show notifications when app is in foreground (e.g. scheduled reminders)
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export default function RootLayout() {
  const queryClient = useMemo(() => new QueryClient(), []);

  useKeepAwake();
  usePhonePortraitLock();

  useEffect(() => {
    runMigrations();
    deleteRemovedModelFiles().catch((e) => console.warn("[OfflineMate] Deleting removed models failed:", e));
    attachDownloadKeepAlive();
    // Nothing is downloading yet at launch, so any .part file is from an interrupted download.
    cleanupStalePartFiles().catch((e) => console.warn("[OfflineMate] Partial download cleanup failed:", e));
    llmEngine.setBackgroundSafeDelay((ms) => downloadKeepAlive.backgroundSafeDelay(ms));
    const sub = registerBackgroundUnload(() => llmEngine.unload(), {
      isDownloading: () => downloadKeepAlive.isActive(),
    });
    // Android cancels exact reminders when their permission is turned off, and can run others late.
    attachReminderAlarmsModule();
    void restoreReminders();
    // Weekly backups run when the app opens or comes back, a little later so they don't slow the start.
    // Saved settings load asynchronously, so wait for them before checking.
    const weeklyBackup = () => {
      const run = () => void runWeeklyBackupIfDue().catch((e) => console.warn("[OfflineMate] Weekly backup check failed:", e));
      if (useBackupStore.persist.hasHydrated()) run();
      else useBackupStore.persist.onFinishHydration(run);
    };
    const backupTimer = setTimeout(weeklyBackup, 15_000);
    const reminders = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void restoreReminders();
        weeklyBackup();
      }
    });
    return () => {
      sub.remove();
      reminders.remove();
      clearTimeout(backupTimer);
    };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="dark" hidden={false} />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" options={{ statusBarStyle: "dark" }} />
            <Stack.Screen
              name="onboarding"
              options={{
                presentation: "modal",
                // The default background is light. It showed above the header on the closed iPhone Duo.
                contentStyle: { backgroundColor: "#030712" },
                headerShown: true,
                title: "Setup",
                // Match the dark onboarding screen. An opaque background also keeps iOS from
                // laying the screen out underneath a translucent header.
                headerStyle: { backgroundColor: "#030712" },
                headerTintColor: "#e5e7eb",
                headerShadowVisible: false,
                // iOS uses view-controller-based status bar appearance, so the style is set per screen.
                statusBarStyle: "light",
              }}
            />
          </Stack>
          <DownloadOverlay />
        </QueryClientProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

