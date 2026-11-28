import { beginDownload, type DownloadHandle, type DownloadKind } from "@/stores/download-store";

/**
 * ExecuTorch downloads a model itself when it loads one that isn't in the app's models folder (other
 * models first used from Chat, and notes search). These use its own files, so they can't go through
 * `model-manager`, but they show the same progress screen and its Cancel really stops them.
 */
type CancelSource = (source: string) => Promise<void>;

let cancelSource: CancelSource | null = null;

/** Set at app start (`app/_layout.tsx`); keeps the native downloader out of unit tests. */
export function attachExecutorchCancel(cancel: CancelSource) {
  cancelSource = cancel;
}

type DeleteSource = (source: string) => Promise<void>;

let deleteSource: DeleteSource | null = null;

/** Set at app start, like `attachExecutorchCancel`. */
export function attachExecutorchDelete(remove: DeleteSource) {
  deleteSource = remove;
}

/** Deletes ExecuTorch's own copy of a model file, if it has one. Never fails a delete of the app's files. */
export async function deleteExecutorchCopy(source: string): Promise<void> {
  try {
    await deleteSource?.(source);
  } catch (err) {
    console.warn("[OfflineMate] Could not delete ExecuTorch's copy:", err);
  }
}

export interface ExecutorchDownload {
  /** Pass to ExecuTorch. It's only called while the model file downloads, so nothing shows otherwise. */
  onProgress: (progress: number) => void;
  /** True once the user cancelled it. */
  wasCancelled: () => boolean;
  /** Call in `finally`. Progress that arrives later is ignored, so the screen can't come back. */
  end: () => void;
}

export function trackExecutorchDownload(
  kind: DownloadKind,
  modelSource: unknown,
  totalBytes: number,
  label: string,
): ExecutorchDownload {
  let handle: DownloadHandle | null = null;
  let ended = false;
  let cancelled = false;

  const stop = async () => {
    if (!cancelSource || typeof modelSource !== "string") throw new Error("This download can't be cancelled");
    // Set first: cancelling makes the load fail right away, and its error handler asks wasCancelled().
    cancelled = true;
    try {
      await cancelSource(modelSource);
    } catch (err) {
      cancelled = false;
      throw err;
    }
  };

  const hide = () => {
    handle?.end();
    handle = null;
  };

  return {
    onProgress(progress) {
      if (ended || cancelled) return;
      if (progress >= 1) {
        hide();
        return;
      }
      handle ??= beginDownload(kind, stop);
      const p = Math.max(0, progress);
      handle.update(p, totalBytes > 0 ? { written: p * totalBytes, total: totalBytes } : undefined, label);
    },
    wasCancelled: () => cancelled,
    end() {
      ended = true;
      hide();
    },
  };
}
