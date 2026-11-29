import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { downloadKeepAlive, type KeepAliveNative } from "@/ai/download-keepalive";
import { setResumePartialDownloads } from "@/ai/model-manager";

/**
 * Android download setup, once at app start: the foreground service that keeps a download going when
 * the user switches apps (`modules/download-keepalive`), and continuing interrupted downloads.
 */
export function attachDownloadKeepAlive() {
  if (Platform.OS !== "android") return;
  setResumePartialDownloads(true);
  downloadKeepAlive.attach(requireOptionalNativeModule<KeepAliveNative>("DownloadKeepAlive"));
}
