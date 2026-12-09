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

  it("says whether a download is running, for freeing the model when the app is left", () => {
    const { keepAlive } = setup();
    expect(keepAlive.isActive()).toBe(false);
    keepAlive.begin("setup");
    keepAlive.begin("voice");
    keepAlive.end("setup");
    expect(keepAlive.isActive()).toBe(true);
    keepAlive.end("voice");
    expect(keepAlive.isActive()).toBe(false);
  });

  it("counts a download as running even when the notification couldn't start", () => {
    const native = { start: vi.fn(() => false), update: vi.fn(), stop: vi.fn() };
    const keepAlive = createDownloadKeepAlive(native);
    keepAlive.begin("setup");
    expect(keepAlive.isActive()).toBe(true);
  });

  it("offers the native delay, or null without one", async () => {
    const delay = vi.fn(() => Promise.resolve());
    const withDelay = createDownloadKeepAlive({ start: vi.fn(() => true), update: vi.fn(), stop: vi.fn(), delay });
    await withDelay.backgroundSafeDelay(1500);
    expect(delay).toHaveBeenCalledWith(1500);
    expect(createDownloadKeepAlive().backgroundSafeDelay(1500)).toBeNull();
    const { keepAlive } = setup();
    expect(keepAlive.backgroundSafeDelay(1500)).toBeNull();
  });
});
