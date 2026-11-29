import { create } from "zustand";
import { createRateTracker, describeDownload } from "@/utils/download-format";

/** What is downloading, in plain words: decides the title and what Cancel means for the user. */
export type DownloadKind = "assistant" | "voice" | "notes";

export interface ActiveDownload {
  id: number;
  kind: DownloadKind;
  progress: number;
  /** Which file is downloading: "Chat model", "Voice model"… */
  label: string;
  /** "1.2 GB of 2.3 GB · 4.1 MB/s · about 4 min left" */
  detail: string;
  cancelling: boolean;
  /** Stops the download itself, not just the screen. */
  cancel: () => void;
}

interface DownloadState {
  downloads: ActiveDownload[];
  /** A download is paused until the phone is back online, so its progress stands still. */
  waitingForInternet: boolean;
}

/**
 * Every model download in the app, wherever it starts (setup, Settings, Chat, voice, notes search).
 * `DownloadOverlay` covers the app with the progress and a Cancel button while there is one.
 */
export const useDownloadStore = create<DownloadState>(() => ({ downloads: [], waitingForInternet: false }));

export interface DownloadHandle {
  update: (progress: number, bytes?: { written: number; total: number }, label?: string) => void;
  end: () => void;
}

let nextId = 0;

/** Shows a download. Always call `end()` when it finishes, fails or is cancelled (use `finally`). */
export function beginDownload(kind: DownloadKind, stop: () => Promise<void>): DownloadHandle {
  const id = ++nextId;
  const rate = createRateTracker();

  const patch = (change: Partial<ActiveDownload>) =>
    useDownloadStore.setState((s) => ({
      downloads: s.downloads.map((d) => (d.id === id ? { ...d, ...change } : d)),
    }));

  const cancel = () => {
    const current = useDownloadStore.getState().downloads.find((d) => d.id === id);
    if (!current || current.cancelling) return;
    patch({ cancelling: true });
    // If stopping fails, the button comes back so the user is never stuck behind the screen.
    stop().catch((err) => {
      console.warn("[OfflineMate] Could not cancel the download:", err);
      patch({ cancelling: false });
    });
  };

  useDownloadStore.setState((s) => ({
    downloads: [...s.downloads, { id, kind, progress: 0, label: "", detail: "Starting…", cancelling: false, cancel }],
  }));

  return {
    update(progress, bytes, label = "") {
      patch({
        progress: Math.min(1, Math.max(0, progress)),
        label,
        detail:
          bytes && bytes.total > 0
            ? describeDownload(bytes.written, bytes.total, rate.update(bytes.written, Date.now()))
            : "",
      });
    },
    end() {
      useDownloadStore.setState((s) => ({ downloads: s.downloads.filter((d) => d.id !== id) }));
    },
  };
}
