import { describe, expect, it } from "vitest";
import {
  getBreakpoint,
  getSeparatingHinge,
  getWindowClass,
  keyboardOverlap,
  shouldLockPortrait,
  spaceBelowComposer,
  splitAroundHinge,
  type FoldFeature,
} from "@/utils/layout";

describe("window size classes", () => {
  it("keeps phones compact, including landscape phones", () => {
    expect(getWindowClass(360)).toBe("compact");
    expect(getWindowClass(411)).toBe("compact");
    expect(getWindowClass(599)).toBe("compact");
    expect(getBreakpoint(411)).toEqual({ windowClass: "compact", isWide: false, isTwoPane: false, hinge: null });
  });

  it("treats tablets in portrait as medium (single pane, capped width)", () => {
    expect(getWindowClass(600)).toBe("medium");
    expect(getWindowClass(800)).toBe("medium");
    expect(getBreakpoint(800)).toEqual({ windowClass: "medium", isWide: true, isTwoPane: false, hinge: null });
  });

  it("treats tablets in landscape as expanded (two panes)", () => {
    expect(getWindowClass(840)).toBe("expanded");
    expect(getWindowClass(1280)).toBe("expanded");
    expect(getBreakpoint(1280)).toEqual({ windowClass: "expanded", isWide: true, isTwoPane: true, hinge: null });
  });
});

describe("portrait lock", () => {
  it("locks phones to portrait in either orientation", () => {
    expect(shouldLockPortrait(411, 914)).toBe(true);
    expect(shouldLockPortrait(914, 411)).toBe(true);
  });

  it("lets tablets and unfolded foldables rotate", () => {
    expect(shouldLockPortrait(800, 1280)).toBe(false);
    expect(shouldLockPortrait(1280, 800)).toBe(false);
    expect(shouldLockPortrait(960, 600)).toBe(false);
  });
});

// Pixel Fold-like inner display: 841 x 701 dp in landscape, fold down the middle.
const fold = (overrides: Partial<FoldFeature> = {}): FoldFeature => ({
  state: "halfOpened",
  orientation: "vertical",
  isSeparating: true,
  occludesContent: false,
  x: 420,
  y: 0,
  width: 0,
  height: 701,
  ...overrides,
});

// Measured on the foldable emulator (density 2.625): an 841 px keyboard and an 84 px navigation bar.
const KEYBOARD = 841 / 2.625;
const NAV_BAR = 84 / 2.625;

describe("Chat's message box and the keyboard", () => {
  const lift = (inset: number, tabletop: Parameters<typeof spaceBelowComposer>[1], composer: number | null) =>
    keyboardOverlap(KEYBOARD, spaceBelowComposer(inset, tabletop, composer));

  it("moves by the whole keyboard on phones, where the tab bar hides", () => {
    expect(lift(0, null, 76)).toBe(KEYBOARD);
  });

  it("doesn't count the navigation bar twice on wide screens", () => {
    expect(lift(NAV_BAR, null, 76)).toBeCloseTo(KEYBOARD - NAV_BAR);
  });

  it("stays still in tabletop posture when the keyboard doesn't reach it", () => {
    expect(lift(NAV_BAR, { leading: 350, gap: 0, trailing: 388 }, 76)).toBe(0);
  });

  it("moves only by the part the keyboard covers in tabletop posture", () => {
    // Space below: 32 + 200 - 76 = 156.
    expect(lift(NAV_BAR, { leading: 350, gap: 20, trailing: 200 }, 76)).toBeCloseTo(KEYBOARD - 156);
    // A taller message box, such as with a photo, has less space below it.
    expect(lift(NAV_BAR, { leading: 350, gap: 20, trailing: 200 }, 150)).toBeCloseTo(KEYBOARD - 82);
  });

  it("uses only the navigation bar until the message box is measured", () => {
    expect(lift(NAV_BAR, { leading: 350, gap: 0, trailing: 388 }, null)).toBeCloseTo(KEYBOARD - NAV_BAR);
  });

  it("never moves down when the keyboard is closed or very short", () => {
    expect(keyboardOverlap(0, NAV_BAR)).toBe(0);
    expect(keyboardOverlap(10, NAV_BAR)).toBe(0);
  });

  it("stays off the fold with the keyboard closed, even if it's taller than the bottom half", () => {
    const spaceBelow = spaceBelowComposer(0, { leading: 350, gap: 0, trailing: 120 }, 190);
    expect(spaceBelow).toBe(-70);
    expect(keyboardOverlap(0, spaceBelow)).toBe(0);
    expect(keyboardOverlap(300, spaceBelow)).toBe(370);
  });
});

describe("foldable hinge", () => {
  it("ignores a flat fold, so an unfolded screen is one continuous surface", () => {
    expect(getSeparatingHinge([fold({ state: "flat", isSeparating: false })], 841, 701)).toBeNull();
    expect(getSeparatingHinge([], 841, 701)).toBeNull();
  });

  it("reads a half-opened vertical fold as book posture", () => {
    expect(getSeparatingHinge([fold()], 841, 701)).toEqual({ posture: "book", start: 420, end: 420 });
  });

  it("reads a half-opened horizontal fold as tabletop posture, keeping a hinge gap", () => {
    const f = fold({ orientation: "horizontal", x: 0, y: 410, width: 701, height: 20 });
    expect(getSeparatingHinge([f], 701, 841)).toEqual({ posture: "tabletop", start: 410, end: 430 });
  });

  it("ignores folds on the window edge (split screen beside the fold)", () => {
    expect(getSeparatingHinge([fold({ x: 0 })], 420, 701)).toBeNull();
    expect(getSeparatingHinge([fold({ x: 420 })], 420, 701)).toBeNull();
  });

  it("uses two panes in book posture even when the window is only medium width", () => {
    const hinge = { posture: "book" as const, start: 395, end: 395 };
    expect(getBreakpoint(790, hinge).isTwoPane).toBe(true);
    expect(getBreakpoint(790).isTwoPane).toBe(false);
    expect(getBreakpoint(500, hinge).isTwoPane).toBe(false);
    const tabletop = { posture: "tabletop" as const, start: 395, end: 395 };
    expect(getBreakpoint(790, tabletop).isTwoPane).toBe(false);
  });

  it("splits a container at the fold, relative to the container's own position", () => {
    const hinge = { posture: "book" as const, start: 420, end: 420 };
    // Pane row starts right of a 96 dp navigation rail.
    expect(splitAroundHinge(hinge, { x: 96, y: 0, width: 745, height: 650 })).toEqual({
      leading: 324,
      gap: 0,
      trailing: 421,
    });
  });

  it("skips the hinge gap and splits vertically in tabletop posture", () => {
    const hinge = { posture: "tabletop" as const, start: 410, end: 430 };
    expect(splitAroundHinge(hinge, { x: 0, y: 60, width: 701, height: 781 }, 120)).toEqual({
      leading: 350,
      gap: 20,
      trailing: 411,
    });
  });

  it("gives up when a pane would be too small or there is nothing to split", () => {
    const hinge = { posture: "book" as const, start: 420, end: 420 };
    expect(splitAroundHinge(hinge, { x: 300, y: 0, width: 541, height: 650 })).toBeNull();
    expect(splitAroundHinge(null, { x: 0, y: 0, width: 841, height: 650 })).toBeNull();
    expect(splitAroundHinge(hinge, null)).toBeNull();
  });
});
