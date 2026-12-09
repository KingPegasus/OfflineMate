import { AppState, Platform, type AppStateStatus } from "react-native";
import { isWaitingForUser } from "@/utils/user-wait";

const IOS_BACKGROUND_UNLOAD_DELAY_MS = 2000;

type AppStateLike = {
  addEventListener(type: "change", listener: (state: AppStateStatus) => void): { remove(): void };
};

export type BackgroundUnloadOptions = {
  /** Whether a model download is running (Android: the download service keeps the app running). */
  isDownloading: () => boolean;
  platform?: string;
  appState?: AppStateLike;
  /** Whether the app itself opened a prompt, the camera or the photo picker (`waitingForUser`). */
  isWaitingForUser?: () => boolean;
};

/**
 * When to free the AI model after the app leaves the screen.
 *
 * Android: only when a download is still running. Then the download service keeps the app running,
 * so Play counts it as a background app (1.5 GB limit on 8 GB phones; a loaded model is about 3 GB),
 * and it's freed straight away, from this event rather than a timer: React Native stops JavaScript
 * timers while the app is paused, so the old 2-second timer never fired (measured 2026-12-10).
 * Otherwise the model stays loaded, so coming back after a quick look needs no reload (36 s for
 * Balanced's photo model on the emulator). Android puts the app in the cached state, which Play's
 * memory limits don't cover, and closes it if it needs the memory. See "Play memory and DEX
 * requirements" in docs/PLATFORM_ISSUES.md.
 *
 * Never while the app is waiting on something it opened itself (a permission prompt, the camera or
 * the photo picker): Android reports those as leaving the app too, and a reply may be in progress.
 *
 * iOS: freed 2 seconds after leaving, as before (timers still run until iOS suspends the app).
 */
export function registerBackgroundUnload(onUnload: () => void, options: BackgroundUnloadOptions) {
  const platform = options.platform ?? Platform.OS;
  const appState = options.appState ?? AppState;
  const waiting = options.isWaitingForUser ?? isWaitingForUser;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const cancelUnload = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  };

  const onLeave = () => {
    if (waiting()) return;
    if (platform === "android") {
      if (options.isDownloading()) onUnload();
      return;
    }
    if (timeoutId) return;
    timeoutId = setTimeout(() => {
      timeoutId = null;
      onUnload();
    }, IOS_BACKGROUND_UNLOAD_DELAY_MS);
  };

  return appState.addEventListener("change", (state: AppStateStatus) => {
    if (state === "active") cancelUnload();
    else onLeave();
  });
}
