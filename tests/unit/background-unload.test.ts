import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppStateStatus } from "react-native";
import { registerBackgroundUnload } from "@/utils/performance";
import { waitingForUser } from "@/utils/user-wait";

vi.mock("react-native", () => ({ AppState: { addEventListener: vi.fn() }, Platform: { OS: "android" } }));

function fakeAppState() {
  const listeners = new Set<(s: AppStateStatus) => void>();
  return {
    addEventListener: (_type: "change", l: (s: AppStateStatus) => void) => {
      listeners.add(l);
      return { remove: () => listeners.delete(l) };
    },
    set(state: AppStateStatus) {
      listeners.forEach((l) => l(state));
    },
  };
}

function setup(platform: string, downloading = false) {
  const appState = fakeAppState();
  const onUnload = vi.fn();
  const state = { downloading };
  const sub = registerBackgroundUnload(onUnload, {
    platform,
    appState,
    isDownloading: () => state.downloading,
  });
  return { appState, onUnload, state, sub };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// Measured 2026-12-10 (0.15.0, Pixel emulator): React Native stops JavaScript timers while the app is
// paused, so the old 2-second unload timer never fired on Android and the model (3.09 GB) stayed loaded.
describe("registerBackgroundUnload on Android", () => {
  it("keeps the model when the app is left with no download running, however long it's away", () => {
    const { appState, onUnload } = setup("android");
    appState.set("background");
    vi.advanceTimersByTime(10 * 60_000);
    expect(onUnload).not.toHaveBeenCalled();
    appState.set("active");
    expect(onUnload).not.toHaveBeenCalled();
  });

  it("frees the model at once, without a timer, when the app is left during a download", () => {
    const { appState, onUnload } = setup("android", true);
    appState.set("background");
    expect(onUnload).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("frees it each time the app is left while downloading, and not after the download ends", () => {
    const { appState, onUnload, state } = setup("android", true);
    appState.set("background");
    appState.set("active");
    appState.set("background");
    expect(onUnload).toHaveBeenCalledTimes(2);
    state.downloading = false;
    appState.set("active");
    appState.set("background");
    expect(onUnload).toHaveBeenCalledTimes(2);
  });

  it("doesn't free it while the app waits on a prompt, the camera or the photo picker it opened", async () => {
    const { appState, onUnload } = setup("android", true);
    let close: (v: string) => void = () => {};
    const picker = waitingForUser(new Promise<string>((r) => (close = r)));
    appState.set("background");
    expect(onUnload).not.toHaveBeenCalled();
    close("photo");
    await picker;
    appState.set("active");
    appState.set("background");
    expect(onUnload).toHaveBeenCalledOnce();
  });

  it("stops listening when removed", () => {
    const { appState, onUnload, sub } = setup("android", true);
    sub.remove();
    appState.set("background");
    expect(onUnload).not.toHaveBeenCalled();
  });
});

describe("registerBackgroundUnload on iOS (unchanged)", () => {
  it("frees the model 2 seconds after leaving", () => {
    const { appState, onUnload } = setup("ios");
    appState.set("background");
    vi.advanceTimersByTime(1999);
    expect(onUnload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onUnload).toHaveBeenCalledOnce();
  });

  it("keeps it when the app comes back within 2 seconds", () => {
    const { appState, onUnload } = setup("ios");
    appState.set("inactive");
    appState.set("background");
    vi.advanceTimersByTime(1000);
    appState.set("active");
    vi.advanceTimersByTime(5000);
    expect(onUnload).not.toHaveBeenCalled();
  });
});
