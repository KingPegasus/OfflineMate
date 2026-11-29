import { afterEach, beforeEach, vi } from "vitest";
import {
  cancelActiveDownloads,
  cleanupStalePartFiles,
  DownloadCancelledError,
  DOWNLOAD_STALL_MS,
  downloadTierChatAndVoice,
  downloadTierChatModel,
  downloadTierVoiceModel,
  hasUsableAssistant,
  OFFLINE_WAIT_MS,
  getMissingDownloadBytes,
  hasEnoughSpace,
  getTierChatAssets,
  removeTruncatedChatModel,
  setResumePartialDownloads,
} from "@/ai/model-manager";
import { useDownloadStore } from "@/stores/download-store";
import * as Network from "expo-network";

const fs = vi.hoisted(() => ({
  documentDirectory: "file:///data/app/files/",
  getInfoAsync: vi.fn(async (_path: string): Promise<{ exists: boolean; size?: number }> => ({ exists: false })),
  makeDirectoryAsync: vi.fn(async () => undefined),
  deleteAsync: vi.fn(async () => undefined),
  moveAsync: vi.fn(async (_args: { from: string; to: string }) => undefined),
  createDownloadResumable: vi.fn(),
  readDirectoryAsync: vi.fn(async (_path: string): Promise<string[]> => []),
}));

vi.mock("expo-file-system/legacy", () => fs);

const WHISPER_TINY = "file:///data/app/files/models/whisper-tiny.en.bin";

function mockDownload(status: number) {
  fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
    downloadAsync: vi.fn(async () => ({ uri, status })),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  fs.getInfoAsync.mockImplementation(async (path: string) => ({ exists: path.endsWith("/models") }));
});

describe("model asset download", () => {
  it("writes to a .part file and moves it into place only after it completes", async () => {
    mockDownload(200);
    await downloadTierVoiceModel("lite");

    expect(fs.createDownloadResumable).toHaveBeenCalledWith(
      expect.any(String),
      `${WHISPER_TINY}.part`,
      {},
      expect.any(Function),
    );
    expect(fs.moveAsync).toHaveBeenCalledWith({ from: `${WHISPER_TINY}.part`, to: WHISPER_TINY });
  });

  it("never moves a failed download into place", async () => {
    mockDownload(404);
    await expect(downloadTierVoiceModel("lite")).rejects.toThrow(/HTTP 404/);
    expect(fs.moveAsync).not.toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalledWith(`${WHISPER_TINY}.part`, { idempotent: true });
  });

  it("shares one download when the same file is requested twice at once", async () => {
    mockDownload(200);
    await Promise.all([downloadTierVoiceModel("lite"), downloadTierVoiceModel("lite")]);
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(1);
  });

  it("retries a 503 and succeeds on the next attempt", async () => {
    const statuses = [503, 200];
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
      downloadAsync: vi.fn(async () => ({ uri, status: statuses.shift() })),
    }));
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(2);
    expect(fs.moveAsync).toHaveBeenCalledTimes(1);
  });

  it("sends progress to every caller waiting on a shared download", async () => {
    let release: () => void = () => undefined;
    fs.createDownloadResumable.mockImplementation(
      (_url: string, uri: string, _opts: unknown, onEvent: (e: object) => void) => ({
        downloadAsync: vi.fn(
          () =>
            new Promise((resolve) => {
              release = () => {
                onEvent({ totalBytesWritten: 50, totalBytesExpectedToWrite: 100 });
                resolve({ uri, status: 200 });
              };
            }),
        ),
      }),
    );
    const first = vi.fn();
    const second = vi.fn();
    const a = downloadTierVoiceModel("lite", first);
    await vi.waitFor(() => expect(fs.createDownloadResumable).toHaveBeenCalled());
    const b = downloadTierVoiceModel("lite", second);
    // Let the second caller get past ensureModelsDirectory and join the running download.
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all([a, b]);
    expect(first).toHaveBeenCalledWith(0.5, "Voice model", {
      bytesWritten: 50,
      bytesTotal: 100,
    });
    expect(second).toHaveBeenCalledWith(0.5, "Voice model", {
      bytesWritten: 50,
      bytesTotal: 100,
    });
  });

  it("weights progress by bytes, not by file count", async () => {
    // MiniCPM5: 1292 MB model, ~5 MB tokenizer, tiny config. Half the model is ~50%, not 17% (1 of 3 files / 2).
    const MB = 1024 * 1024;
    const sizes: Record<string, number> = {
      pte: 1292 * MB,
      json: 5 * MB,
      config: 3000,
    };
    const events: [number, string | undefined][] = [];
    fs.createDownloadResumable.mockImplementation(
      (url: string, uri: string, _opts: unknown, onEvent: (e: object) => void) => ({
        downloadAsync: vi.fn(async () => {
          const total = url.endsWith(".pte") ? sizes.pte : url.includes("tokenizer_config") ? sizes.config : sizes.json;
          onEvent({
            totalBytesWritten: total / 2,
            totalBytesExpectedToWrite: total,
          });
          onEvent({
            totalBytesWritten: total,
            totalBytesExpectedToWrite: total,
          });
          return { uri, status: 200 };
        }),
      }),
    );
    await downloadTierChatModel("standard", "minicpm5-2b", (progress, label) =>
      events.push([Math.round(progress * 100), label]),
    );
    expect(events).toContainEqual([50, "Chat model"]);
    expect(events.at(-1)?.[0]).toBe(100);
  });

  it("stops and rejects with DownloadCancelledError when cancelled", async () => {
    const cancelAsync = vi.fn(async () => undefined);
    let finish: (v: unknown) => void = () => undefined;
    fs.createDownloadResumable.mockImplementation(() => ({
      downloadAsync: vi.fn(() => new Promise((resolve) => (finish = resolve))),
      cancelAsync,
    }));
    const pending = downloadTierVoiceModel("lite");
    await vi.waitFor(() => expect(fs.createDownloadResumable).toHaveBeenCalled());
    await cancelActiveDownloads();
    finish(undefined);
    await expect(pending).rejects.toBeInstanceOf(DownloadCancelledError);
    expect(cancelAsync).toHaveBeenCalled();
    expect(fs.moveAsync).not.toHaveBeenCalled();
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(1);
  });
});

describe("cancelling one screen's download", () => {
  it("leaves downloads of other files running", async () => {
    const cancelAsync = vi.fn(async () => undefined);
    let finish: (v: unknown) => void = () => undefined;
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
      downloadAsync: vi.fn(() => new Promise((resolve) => (finish = () => resolve({ uri, status: 200 })))),
      cancelAsync,
    }));
    const pending = downloadTierVoiceModel("lite");
    await vi.waitFor(() => expect(fs.createDownloadResumable).toHaveBeenCalled());
    await cancelActiveDownloads(["file:///data/app/files/models/some-other-model.pte"]);
    expect(cancelAsync).not.toHaveBeenCalled();
    finish(undefined);
    await expect(pending).resolves.toBeDefined();
  });
});

describe("download size before a re-download", () => {
  it("counts files that will be replaced even though they exist", async () => {
    const assets = getTierChatAssets("standard", "minicpm5-2b");
    fs.getInfoAsync.mockImplementation(async () => ({ exists: true }));
    await expect(getMissingDownloadBytes(assets)).resolves.toBe(0);
    const all = assets.reduce((n, a) => n + a.estimatedBytes, 0);
    await expect(getMissingDownloadBytes(assets, assets)).resolves.toBe(all);
  });
});

describe("download space check", () => {
  const MB = 1024 * 1024;
  it("wants the download plus 10% and 200 MB free", () => {
    expect(hasEnoughSpace(1000 * MB, 1300 * MB)).toBe(true);
    expect(hasEnoughSpace(1000 * MB, 1299 * MB)).toBe(false);
    expect(hasEnoughSpace(1000 * MB, null)).toBe(true);
  });
});

describe("stale partial downloads", () => {
  it("deletes .part files and keeps finished models", async () => {
    fs.readDirectoryAsync.mockResolvedValue(["model.pte.part", "whisper-tiny.en.bin"]);
    await expect(cleanupStalePartFiles()).resolves.toBe(1);
    expect(fs.deleteAsync).toHaveBeenCalledWith("file:///data/app/files/models/model.pte.part", {
      idempotent: true,
    });
    expect(fs.deleteAsync).toHaveBeenCalledTimes(1);
  });
});

describe("truncated model check", () => {
  // MiniCPM5 has real asset URLs; the executorch constants used by Lite are stubs in tests.
  const modelPath = () =>
    getTierChatAssets("standard", "minicpm5-2b").find((a) => a.id === "minicpm5-2b-model")!.destination;

  function mockRemoteSize(size: number | null) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        size === null
          ? Promise.reject(new Error("offline"))
          : { ok: true, headers: new Headers({ "content-length": String(size) }) },
      ),
    );
  }

  beforeEach(() => {
    fs.getInfoAsync.mockImplementation(async (path: string) =>
      path === modelPath() ? { exists: true, size: 555 } : { exists: path.endsWith("/models") },
    );
  });

  it("deletes a model file shorter than the server's copy", async () => {
    mockRemoteSize(560);
    await expect(removeTruncatedChatModel("standard", "minicpm5-2b")).resolves.toBe(true);
    expect(fs.deleteAsync).toHaveBeenCalledWith(modelPath(), { idempotent: true });
  });

  it("keeps a complete file", async () => {
    mockRemoteSize(555);
    await expect(removeTruncatedChatModel("standard", "minicpm5-2b")).resolves.toBe(false);
    expect(fs.deleteAsync).not.toHaveBeenCalled();
  });

  it("keeps the file when the size can't be checked offline", async () => {
    mockRemoteSize(null);
    await expect(removeTruncatedChatModel("standard", "minicpm5-2b")).resolves.toBe(false);
    expect(fs.deleteAsync).not.toHaveBeenCalled();
  });
});

describe("continuing an interrupted download (Android)", () => {
  const MB = 1024 * 1024;
  const PART = `${WHISPER_TINY}.part`;
  let partSize = 0;

  beforeEach(() => {
    setResumePartialDownloads(true);
    partSize = 0;
    fs.getInfoAsync.mockImplementation(async (path: string) =>
      path === PART ? { exists: partSize > 0, size: partSize } : { exists: path.endsWith("/models") },
    );
  });
  afterEach(() => setResumePartialDownloads(false));

  /** Each step: bytes in the .part file when that attempt ends, and its outcome. */
  function mockAttempts(steps: { partAfter: number; status?: number; drop?: boolean }[]) {
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => {
      const step = steps.shift()!;
      return {
        downloadAsync: vi.fn(async () => {
          partSize = step.partAfter;
          if (step.drop) throw new Error("java.net.SocketException: Connection reset");
          return { uri, status: step.status ?? 200 };
        }),
      };
    });
  }

  it("asks for the rest of the file instead of starting over", async () => {
    mockAttempts([
      { partAfter: 5 * MB, drop: true },
      { partAfter: 8 * MB, status: 206 },
    ]);
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(2);
    expect(fs.createDownloadResumable.mock.calls[0]).toHaveLength(4);
    expect(fs.createDownloadResumable.mock.calls[1]?.[4]).toBe(String(5 * MB));
    expect(fs.moveAsync).toHaveBeenCalledWith({ from: PART, to: WHISPER_TINY });
  });

  it("starts over when the server sends the whole file instead of the rest", async () => {
    mockAttempts([
      { partAfter: 5 * MB, drop: true },
      { partAfter: 13 * MB, status: 200 },
      { partAfter: 8 * MB, status: 200 },
    ]);
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(3);
    expect(fs.createDownloadResumable.mock.calls[2]).toHaveLength(4);
    expect(fs.deleteAsync).toHaveBeenCalledWith(PART, { idempotent: true });
    expect(fs.moveAsync).toHaveBeenCalledTimes(1);
  });

  it("doesn't count drops that got further as failed tries", async () => {
    mockAttempts([
      { partAfter: 2 * MB, drop: true },
      { partAfter: 4 * MB, drop: true },
      { partAfter: 6 * MB, drop: true },
      { partAfter: 8 * MB, status: 206 },
    ]);
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(4);
    expect(fs.moveAsync).toHaveBeenCalledTimes(1);
  }, 15000);

  it("starts over on iOS, where resume data isn't a byte count", async () => {
    setResumePartialDownloads(false);
    mockAttempts([
      { partAfter: 5 * MB, drop: true },
      { partAfter: 8 * MB, status: 200 },
    ]);
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable.mock.calls[1]).toHaveLength(4);
  });
});

describe("trying a failed download again (Android)", () => {
  const PART = `${WHISPER_TINY}.part`;
  afterEach(() => setResumePartialDownloads(false));

  it("continues from the partial file a failed try left", async () => {
    setResumePartialDownloads(true);
    fs.getInfoAsync.mockImplementation(async (path: string) =>
      path === PART ? { exists: true, size: 3000 } : { exists: path.endsWith("/models") },
    );
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
      downloadAsync: vi.fn(async () => ({ uri, status: 206 })),
    }));
    await downloadTierVoiceModel("lite");
    expect(fs.createDownloadResumable.mock.calls[0]?.[4]).toBe("3000");
    expect(fs.deleteAsync).not.toHaveBeenCalledWith(PART, { idempotent: true });
  });
});

describe("a download that stops receiving data (Android)", () => {
  const PART = `${WHISPER_TINY}.part`;
  afterEach(() => {
    setResumePartialDownloads(false);
    vi.useRealTimers();
  });

  it("cancels the stuck attempt after 45 s and continues from the partial file", async () => {
    vi.useFakeTimers();
    setResumePartialDownloads(true);
    let partSize = 0;
    fs.getInfoAsync.mockImplementation(async (path: string) =>
      path === PART ? { exists: partSize > 0, size: partSize } : { exists: path.endsWith("/models") },
    );
    const cancelAsync = vi.fn();
    fs.createDownloadResumable
      .mockImplementationOnce(() => {
        let resolve: (v: undefined) => void = () => undefined;
        cancelAsync.mockImplementation(async () => resolve(undefined));
        return {
          downloadAsync: vi.fn(() => {
            partSize = 4000;
            return new Promise((r) => (resolve = r));
          }),
          cancelAsync,
        };
      })
      .mockImplementationOnce((_url: string, uri: string) => ({
        downloadAsync: vi.fn(async () => ({ uri, status: 206 })),
      }));
    const pending = downloadTierVoiceModel("lite");
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS + 10_000);
    await pending;
    expect(cancelAsync).toHaveBeenCalledTimes(1);
    expect(fs.createDownloadResumable.mock.calls[1]?.[4]).toBe("4000");
    expect(fs.moveAsync).toHaveBeenCalledWith({ from: PART, to: WHISPER_TINY });
  });
});

describe("the download screen's Cancel", () => {
  const screen = () => useDownloadStore.getState().downloads;

  it("shows while downloading and goes away when it finishes or fails", async () => {
    let during = 0;
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
      downloadAsync: vi.fn(async () => {
        during = screen().length;
        return { uri, status: 200 };
      }),
    }));
    await downloadTierVoiceModel("lite");
    expect(during).toBe(1);
    expect(screen()).toEqual([]);
    mockDownload(404);
    await expect(downloadTierVoiceModel("lite")).rejects.toThrow(/404/);
    expect(screen()).toEqual([]);
  });

  it("doesn't start the next file when cancelled between files", async () => {
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
      downloadAsync: vi.fn(async () => ({ uri, status: 200 })),
      cancelAsync: vi.fn(async () => undefined),
    }));
    // The first file is moved into place, then the user taps Cancel.
    fs.moveAsync.mockImplementationOnce(async () => {
      await Promise.resolve().then(() => screen()[0]?.cancel());
    });
    await expect(downloadTierChatModel("standard", "minicpm5-2b")).rejects.toBeInstanceOf(DownloadCancelledError);
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(1);
    expect(screen()).toEqual([]);
  });
});

describe("re-downloading a model that's on the phone", () => {
  const model = getTierChatAssets("standard", "minicpm5-2b").find((a) => a.id.endsWith("-model"))!.destination;
  beforeEach(() => fs.getInfoAsync.mockImplementation(async () => ({ exists: true, size: 1000 })));

  it("keeps the old copy when cancelled", async () => {
    let finish: (v: unknown) => void = () => undefined;
    fs.createDownloadResumable.mockImplementation(() => ({
      downloadAsync: vi.fn(() => new Promise((resolve) => (finish = resolve))),
      cancelAsync: vi.fn(async () => finish(undefined)),
    }));
    const pending = downloadTierChatAndVoice("standard", "minicpm5-2b", undefined, { redownload: true });
    const result = expect(pending).rejects.toBeInstanceOf(DownloadCancelledError);
    await vi.waitFor(() => expect(fs.createDownloadResumable).toHaveBeenCalled());
    useDownloadStore.getState().downloads[0]?.cancel();
    await result;
    expect(fs.deleteAsync).toHaveBeenCalledWith(`${model}.part`, { idempotent: true });
    expect(fs.deleteAsync).not.toHaveBeenCalledWith(model, { idempotent: true });
    expect(fs.moveAsync).not.toHaveBeenCalled();
  });

  it("replaces the old copy only after the new one is complete", async () => {
    mockDownload(200);
    const order: string[] = [];
    fs.deleteAsync.mockImplementation((async (path: string) => void order.push(`delete ${path}`)) as never);
    fs.moveAsync.mockImplementation(async ({ to }) => void order.push(`move ${to}`));
    await downloadTierChatAndVoice("standard", "minicpm5-2b", undefined, { redownload: true });
    expect(order.indexOf(`delete ${model}`)).toBe(order.indexOf(`move ${model}`) - 1);
    // Voice is already there and isn't part of the re-download.
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(getTierChatAssets("standard", "minicpm5-2b").length);
  });
});

describe("hasUsableAssistant", () => {
  it("is true only when some size's chosen model is complete", async () => {
    expect(await hasUsableAssistant({})).toBe(false);
    const ready = new Set(getTierChatAssets("standard", "minicpm5-2b").map((a) => a.destination));
    fs.getInfoAsync.mockImplementation(async (path: string) => ({ exists: ready.has(path) }));
    expect(await hasUsableAssistant({ standard: "minicpm5-2b" })).toBe(true);
    // Downloaded, but not the model Balanced is set to use.
    expect(await hasUsableAssistant({})).toBe(false);
  });
});

describe("going offline during a download (Android)", () => {
  const PART = `${WHISPER_TINY}.part`;
  const online = { type: "WIFI", isConnected: true, isInternetReachable: true } as never;
  const offline = { type: "NONE", isConnected: false, isInternetReachable: false } as never;
  const network = vi.mocked(Network.getNetworkStateAsync);
  const waiting = () => useDownloadStore.getState().waitingForInternet;

  beforeEach(() => {
    vi.useFakeTimers();
    setResumePartialDownloads(true);
    network.mockResolvedValue(offline);
    fs.getInfoAsync.mockImplementation(async (path: string) =>
      path === PART ? { exists: true, size: 4000 } : { exists: path.endsWith("/models") },
    );
    fs.createDownloadResumable.mockImplementation((_url: string, uri: string) => ({
      downloadAsync: vi.fn(async () => {
        if ((await Network.getNetworkStateAsync()).isConnected) return { uri, status: 206 };
        throw new Error("Unable to resolve host");
      }),
      cancelAsync: vi.fn(async () => undefined),
    }));
  });
  afterEach(() => {
    setResumePartialDownloads(false);
    network.mockResolvedValue(online);
    vi.useRealTimers();
  });

  it("waits without using up the retries, then continues from the partial file", async () => {
    const pending = downloadTierVoiceModel("lite");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(waiting()).toBe(true);
    expect(fs.createDownloadResumable).toHaveBeenCalledTimes(1);
    network.mockResolvedValue(online);
    await vi.advanceTimersByTimeAsync(2_000);
    await pending;
    expect(waiting()).toBe(false);
    expect(fs.createDownloadResumable.mock.calls[1]?.[4]).toBe("4000");
  });

  it("stops after the wait and keeps the partial file for Try again", async () => {
    const result = expect(downloadTierVoiceModel("lite")).rejects.toThrow(/resolve host/);
    await vi.advanceTimersByTimeAsync(OFFLINE_WAIT_MS + 2_000);
    await result;
    expect(waiting()).toBe(false);
    expect(fs.deleteAsync).not.toHaveBeenCalledWith(PART, { idempotent: true });
  });

  it("can be cancelled while it waits", async () => {
    const result = expect(downloadTierVoiceModel("lite")).rejects.toBeInstanceOf(DownloadCancelledError);
    await vi.advanceTimersByTimeAsync(10_000);
    useDownloadStore.getState().downloads[0]?.cancel();
    await vi.advanceTimersByTimeAsync(2_000);
    await result;
    expect(waiting()).toBe(false);
    expect(useDownloadStore.getState().downloads).toEqual([]);
    expect(fs.deleteAsync).toHaveBeenCalledWith(PART, { idempotent: true });
  });
});
