import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";
import { checkDownloadPreflight, DownloadCancelledError, type AssetToDownload } from "@/ai/model-manager";
import { downloadFailureMessage, formatBytes } from "@/utils/download-format";

/** Above this, a download on mobile data asks first (model files are hundreds of MB to several GB). */
const MOBILE_DATA_CONFIRM_BYTES = 50 * 1024 * 1024;

export type DownloadOutcome = "done" | "cancelled" | "declined" | "failed";

function confirm(title: string, message: string, okLabel: string, cancelLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancelLabel, style: "cancel", onPress: () => resolve(false) },
        { text: okLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/**
 * One model download at a time, with the checks a multi-GB download needs: offline, free storage,
 * and a confirmation on mobile data. `DownloadOverlay` shows its progress and Cancel.
 */
export function useModelDownload() {
  const [active, setActive] = useState(false);
  const busy = useRef(false);

  const start = useCallback(
    async (
      assets: AssetToDownload[],
      run: () => Promise<unknown>,
      /** Files a re-download deletes and fetches again; they count toward the size checks. */
      options?: { replacing?: AssetToDownload[] },
    ): Promise<DownloadOutcome> => {
      if (busy.current) return "declined";
      busy.current = true;
      try {
        // Each pass is one try; offline and failed downloads offer Try again, which loops.
        for (;;) {
          const outcome = await attempt();
          if (outcome !== "retry") return outcome;
        }
      } finally {
        busy.current = false;
        setActive(false);
      }

      async function attempt(): Promise<DownloadOutcome | "retry"> {
      try {
        const preflight = await checkDownloadPreflight(assets, options?.replacing);
        if (preflight.offline) {
          const retry = await confirm(
            "No internet connection",
            "Connect to Wi-Fi or mobile data, then try again. You only need internet for this download.",
            "Try again",
            "Not now",
          );
          return retry ? "retry" : "declined";
        }
        if (!preflight.enoughSpace) {
          const free = preflight.freeBytes === null ? "" : ` Your phone has ${formatBytes(preflight.freeBytes)} free.`;
          Alert.alert(
            "Not enough space",
            `This download needs about ${formatBytes(preflight.bytesNeeded)}, plus a little room to spare.${free} Delete some photos, videos or apps you don't need, or choose a smaller size.`,
          );
          return "declined";
        }
        if (preflight.onMobileData && preflight.bytesNeeded > MOBILE_DATA_CONFIRM_BYTES) {
          const ok = await confirm(
            "Download on mobile data?",
            `You're not on Wi-Fi. This download is about ${formatBytes(preflight.bytesNeeded)}, which may use your data allowance.`,
            "Download anyway",
            "Wait for Wi-Fi",
          );
          if (!ok) return "declined";
        }

        setActive(true);
        await run();
        return "done";
      } catch (err) {
        if (err instanceof DownloadCancelledError) return "cancelled";
        const raw = err instanceof Error ? err.message : String(err);
        console.warn("[OfflineMate] Model download failed:", raw);
        setActive(false);
        const { title, message } = downloadFailureMessage(raw);
        const retry = await confirm(title, message, "Try again", "Not now");
        return retry ? "retry" : "failed";
      }
      }
    },
    [],
  );

  return { active, start };
}
