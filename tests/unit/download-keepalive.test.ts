import { describe, expect, it, vi } from "vitest";
import { createDownloadKeepAlive } from "@/ai/download-keepalive";

const MB = 1024 * 1024;

function setup() {
  const native = { start: vi.fn(() => true), update: vi.fn(), stop: vi.fn() };
  let t = 0;
  const keepAlive = createDownloadKeepAlive(native, () => t);
  return { native, keepAlive, tick: (ms: number) => (t += ms) };
}

describe("download keep-alive (Android foreground service)", () => {
  it("starts once for overlapping downloads and stops after the last one", () => {
    const { native, keepAlive } = setup();
    keepAlive.begin("setup");
    keepAlive.begin("voice");
    expect(native.start).toHaveBeenCalledTimes(1);
    keepAlive.end("setup");
    expect(native.stop).not.toHaveBeenCalled();
    keepAlive.end("voice");
    expect(native.stop).toHaveBeenCalledTimes(1);
  });

  it("shows the bytes and percent of everything downloading, at most once a second", () => {
    const { native, keepAlive, tick } = setup();
    keepAlive.begin("setup");
    tick(2000);
    keepAlive.progress("setup", 512 * MB, 2048 * MB);
    expect(native.update).toHaveBeenLastCalledWith(
      "Downloading OfflineMate's assistant",
      expect.stringMatching(/ of .* · 25%$/),
      25,
    );
    tick(200);
    keepAlive.progress("setup", 600 * MB, 2048 * MB);
    expect(native.update).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the native module (iOS, tests)", () => {
    const keepAlive = createDownloadKeepAlive(null);
    expect(() => {
      keepAlive.begin("a");
      keepAlive.progress("a", 1, 2);
      keepAlive.end("a");
    }).not.toThrow();
  });

  it("doesn't stop a service Android refused to start", () => {
    const { native, keepAlive } = setup();
    native.start.mockReturnValue(false);
    keepAlive.begin("a");
    keepAlive.progress("a", 1, 2);
    keepAlive.end("a");
    expect(native.update).not.toHaveBeenCalled();
    expect(native.stop).not.toHaveBeenCalled();
  });
});
