import { formatBytes } from "@/utils/download-format";

/**
 * Keeps the app running on Android while model files download, with a progress notification, so
 * switching to another app doesn't stop a multi-GB download (tester report, 0.12.0). Native side:
 * `modules/download-keepalive` (a foreground service). iOS needs nothing: expo-file-system already
 * downloads there in a background URL session. Since 0.15.0 setup and the download popup no longer ask
 * people to keep OfflineMate open: downloads were seen to finish in the background. The native module is attached at app start
 * (`attachDownloadKeepAlive` in `src/ai/download-keepalive-native.ts`), which keeps this file free of
 * React Native imports for tests.
 */
export interface KeepAliveNative {
  start(title: string, text: string): boolean;
  update(title: string, text: string, percent: number): void;
  stop(): void;
  /**
   * Resolves after `ms`, from native code. Unlike setTimeout it also runs while the app is in the
   * background: React Native stops JavaScript timers then.
   */
  delay?(ms: number): Promise<void>;
}

const TITLE = "Downloading OfflineMate's assistant";
const UPDATE_EVERY_MS = 1000;

type Progress = { written: number; total: number };

export function createDownloadKeepAlive(initial: KeepAliveNative | null = null, now: () => number = Date.now) {
  let native = initial;
  const active = new Map<string, Progress>();
  let started = false;
  let lastUpdate = 0;
  let lastPercent = -1;

  function totals() {
    let written = 0;
    let total = 0;
    for (const p of active.values()) {
      written += p.written;
      total += p.total;
    }
    return { written, total };
  }

  function describe() {
    const { written, total } = totals();
    if (total <= 0) return { text: "Starting…", percent: -1 };
    const percent = Math.min(100, Math.floor((written / total) * 100));
    return { text: `${formatBytes(written)} of ${formatBytes(total)} · ${percent}%`, percent };
  }

  return {
    attach(module: KeepAliveNative | null) {
      native = module;
    },
    /** Whether a download is running (started, and not yet finished, failed or cancelled). */
    isActive() {
      return active.size > 0;
    },
    /** A wait that also runs in the background, or null when the native module can't provide one. */
    backgroundSafeDelay(ms: number): Promise<void> | null {
      if (!native?.delay) return null;
      try {
        return native.delay(ms);
      } catch {
        return null;
      }
    },
    /**
     * A download started: one call per list of files (a whole setup download), not per file, so the
     * service isn't stopped between files; Android won't start it again while the app is in the
     * background.
     */
    begin(id: string) {
      active.set(id, { written: 0, total: 0 });
      if (!native || started) return;
      try {
        started = native.start(TITLE, describe().text);
      } catch {
        started = false;
      }
      lastPercent = -1;
    },
    progress(id: string, written: number, total: number) {
      const p = active.get(id);
      if (!p) return;
      p.written = written;
      p.total = total;
      if (!native || !started) return;
      const { text, percent } = describe();
      const t = now();
      if (percent === lastPercent || t - lastUpdate < UPDATE_EVERY_MS) return;
      lastUpdate = t;
      lastPercent = percent;
      try {
        native.update(TITLE, text, percent);
      } catch {
        // The notification is only a convenience; the download carries on.
      }
    },
    /** That download finished, failed or was cancelled. */
    end(id: string) {
      active.delete(id);
      if (active.size > 0 || !native || !started) return;
      started = false;
      try {
        native.stop();
      } catch {
        // Nothing to clean up on the JS side.
      }
    },
  };
}

export const downloadKeepAlive = createDownloadKeepAlive();
