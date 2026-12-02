import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";
import { aiModelsSupported, UNSUPPORTED_PHONE_MESSAGE, UNSUPPORTED_PHONE_TITLE } from "@/ai/ai-support";
import { getDownloadedModels } from "@/ai/downloaded-models";
import { checkDownloadPreflight, DownloadCancelledError, type AssetToDownload } from "@/ai/model-manager";
import { currentAssistantChoice } from "@/hooks/useDeleteModel";
import { downloadFailureMessage, formatBytes, notEnoughSpaceMessage } from "@/utils/download-format";
import { getDeviceRamGb } from "@/utils/device-profiler";
import { checkModelDownload, mayDownload } from "@/utils/ram-rules";
import type { ModelSpec } from "@/ai/model-registry";
import type { ModelTier } from "@/types/assistant";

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
      options?: {
        /** Files a re-download fetches again; they count toward the size checks. */
        replacing?: AssetToDownload[];
        /** Opens the downloaded models; offered when there isn't enough space and some can be deleted. */
        onFreeUpSpace?: () => void;
        /** The size and chat model being downloaded, to check the phone has enough RAM (`ram-rules.ts`). */
        ram?: { tier: ModelTier; model: ModelSpec };
      },
    ): Promise<DownloadOutcome> => {
      if (busy.current) return "declined";
      if (!aiModelsSupported()) {
        Alert.alert(UNSUPPORTED_PHONE_TITLE, UNSUPPORTED_PHONE_MESSAGE);
        return "declined";
      }
      busy.current = true;
      try {
        if (options?.ram) {
          const ram = await getDeviceRamGb().catch(() => null);
          const allowed = await mayDownload(
            checkModelDownload(options.ram.tier, options.ram.model, ram),
            (options.replacing?.length ?? 0) > 0,
            {
              alert: (title, message) => Alert.alert(title, message),
              confirm: (title, message) => confirm(title, message, "Download anyway", "Not now"),
            },
          );
          if (!allowed) return "declined";
        }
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
          const deletable = (await getDownloadedModels(currentAssistantChoice()).catch(() => [])).filter((m) => !m.inUse);
          const { title, message } = notEnoughSpaceMessage(
            preflight.requiredFreeBytes,
            preflight.freeBytes ?? 0,
            options?.onFreeUpSpace ? deletable.reduce((total, m) => total + m.bytes, 0) : 0,
          );
          if (options?.onFreeUpSpace && deletable.length > 0) {
            if (await confirm(title, message, "Delete models", "Not now")) options.onFreeUpSpace();
          } else {
            Alert.alert(title, message);
          }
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
