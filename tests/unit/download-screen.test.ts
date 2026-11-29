import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachExecutorchCancel, trackExecutorchDownload } from "@/ai/executorch-download";
import { beginDownload, useDownloadStore } from "@/stores/download-store";

const MB = 1024 * 1024;
const shown = () => useDownloadStore.getState().downloads;
const URL = "https://example.com/model.pte";

beforeEach(() => {
  useDownloadStore.setState({ downloads: [] });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("the download screen", () => {
  it("shows a download with its size until it ends", () => {
    const handle = beginDownload("assistant", async () => undefined);
    handle.update(0.5, { written: 300 * MB, total: 600 * MB }, "Chat model");
    expect(shown()).toHaveLength(1);
    expect(shown()[0]).toMatchObject({ kind: "assistant", progress: 0.5, label: "Chat model" });
    expect(shown()[0]?.detail).toMatch(/300 MB of 600 MB/);
    handle.end();
    expect(shown()).toEqual([]);
  });

  it("cancels once however often the button is tapped", () => {
    const stop = vi.fn(() => new Promise<void>(() => undefined));
    beginDownload("voice", stop);
    shown()[0]?.cancel();
    shown()[0]?.cancel();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(shown()[0]?.cancelling).toBe(true);
  });

  it("gives the button back when stopping fails, so nobody is stuck", async () => {
    beginDownload("assistant", async () => {
      throw new Error("no");
    });
    shown()[0]?.cancel();
    await vi.waitFor(() => expect(shown()[0]?.cancelling).toBe(false));
  });

  it("keeps showing one download when another ends", () => {
    const first = beginDownload("assistant", async () => undefined);
    beginDownload("notes", async () => undefined);
    first.end();
    expect(shown().map((d) => d.kind)).toEqual(["notes"]);
  });
});

describe("ExecuTorch's own downloads", () => {
  it("shows nothing until it really downloads, and hides when the file is complete", () => {
    const d = trackExecutorchDownload("assistant", URL, 600 * MB, "Chat model");
    expect(shown()).toEqual([]);
    d.onProgress(0.25);
    expect(shown()[0]?.detail).toMatch(/150 MB of 600 MB/);
    d.onProgress(1);
    expect(shown()).toEqual([]);
  });

  it("ignores progress that arrives after it ended", () => {
    const d = trackExecutorchDownload("assistant", URL, 0, "Chat model");
    d.onProgress(0.1);
    d.end();
    d.onProgress(0.2);
    expect(shown()).toEqual([]);
  });

  it("stops the real download, and already counts as cancelled when the load fails", async () => {
    const d = trackExecutorchDownload("notes", URL, 91 * MB, "Notes search");
    let cancelledWhenLoadFailed = false;
    const cancel = vi.fn(async () => {
      cancelledWhenLoadFailed = d.wasCancelled();
    });
    attachExecutorchCancel(cancel);
    d.onProgress(0.1);
    shown()[0]?.cancel();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledWith(URL));
    expect(cancelledWhenLoadFailed).toBe(true);
  });

  it("isn't marked cancelled when ExecuTorch couldn't stop it", async () => {
    attachExecutorchCancel(async () => {
      throw new Error("not downloading");
    });
    const d = trackExecutorchDownload("assistant", URL, 0, "Chat model");
    d.onProgress(0.1);
    shown()[0]?.cancel();
    await vi.waitFor(() => expect(shown()[0]?.cancelling).toBe(false));
    expect(d.wasCancelled()).toBe(false);
  });
});
