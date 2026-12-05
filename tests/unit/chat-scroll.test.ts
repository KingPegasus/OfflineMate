import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatScrollFollower, isNearEnd, NEAR_END_DP, SETTLE_DELAYS_MS } from "@/utils/chat-scroll";

const scrollToEnd = vi.fn();
let chat: ChatScrollFollower;

const at = (fromEnd: number) => ({ contentHeight: 2000, viewHeight: 600, offsetY: 1400 - fromEnd });
/** New text arrives, then the screen reports its new size. */
const newContent = () => {
  chat.contentAdded();
  chat.contentResized();
};
const scrollTo = (fromEnd: number) => {
  chat.touched();
  chat.dragStarted();
  chat.scrollEnded(at(fromEnd));
};

beforeEach(() => {
  vi.useFakeTimers();
  scrollToEnd.mockClear();
  chat = new ChatScrollFollower();
  chat.attach(scrollToEnd);
  chat.setEmpty(false);
});

afterEach(() => vi.useRealTimers());

describe("after Android runs a scroll before the new layout", () => {
  const SETTLED = SETTLE_DELAYS_MS.length;

  it("scrolls again until the layout has had time to change", () => {
    newContent();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(scrollToEnd).toHaveBeenCalledTimes(1 + SETTLED);
    expect(SETTLE_DELAYS_MS.at(-1)).toBeGreaterThanOrEqual(500);
  });

  it("keeps the end in view when the finished reply gets taller just after the last scroll", () => {
    // The layout changes 60 ms after the scroll; a scroll before that stops at the old end.
    let contentEnd = 1000;
    let position = 0;
    scrollToEnd.mockImplementation(() => {
      position = contentEnd;
    });
    newContent();
    setTimeout(() => {
      contentEnd = 1165;
    }, 60);
    vi.advanceTimersByTime(59);
    expect(position).toBe(1000);
    vi.advanceTimersByTime(1000);
    expect(position).toBe(1165);
    scrollToEnd.mockReset();
  });

  it.each([
    ["touching the chat, such as opening thinking steps", () => chat.touched()],
    ["dragging", () => chat.dragStarted()],
    ["a fling", () => chat.flingStarted()],
    ["the screen closing", () => chat.attach(null)],
  ])("stops at once on %s, so it never pulls you back", (_name, interrupt) => {
    newContent();
    vi.advanceTimersByTime(SETTLE_DELAYS_MS[0]);
    scrollToEnd.mockClear();
    interrupt();
    vi.advanceTimersByTime(2000);
    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("doesn't pile up while a reply is being written", () => {
    for (let i = 0; i < 50; i++) newContent();
    scrollToEnd.mockClear();
    vi.advanceTimersByTime(2000);
    expect(scrollToEnd).toHaveBeenCalledTimes(SETTLED);
  });

  it("doesn't scroll again once you've scrolled up", () => {
    newContent();
    scrollTo(700);
    scrollToEnd.mockClear();
    vi.advanceTimersByTime(2000);
    expect(scrollToEnd).not.toHaveBeenCalled();
  });
});

describe("following new messages", () => {
  it("shows each new message and each part of a reply", () => {
    newContent();
    newContent();
    newContent();
    expect(scrollToEnd).toHaveBeenCalledTimes(3);
  });

  it("stays put while you read earlier messages, and follows again at the end", () => {
    scrollTo(700);
    newContent();
    expect(scrollToEnd).not.toHaveBeenCalled();
    scrollTo(0);
    newContent();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("always goes to a message you send, even when you'd scrolled up", () => {
    scrollTo(700);
    chat.goToEnd();
    chat.contentResized();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("never moves while you drag or while a fling is still moving", () => {
    chat.touched();
    chat.dragStarted();
    newContent();
    chat.viewResized();
    chat.scrollEnded(at(0));
    chat.flingStarted();
    newContent();
    expect(scrollToEnd).not.toHaveBeenCalled();
    chat.scrollEnded(at(0));
    newContent();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("uses where the fling ended, not where the finger lifted", () => {
    chat.touched();
    chat.dragStarted();
    chat.scrollEnded(at(10));
    chat.flingStarted();
    chat.scrollEnded(at(900));
    newContent();
    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("doesn't jump when you open a reply's thinking steps, but follows the next reply", () => {
    newContent();
    scrollToEnd.mockClear();
    chat.touched();
    chat.contentResized();
    expect(scrollToEnd).not.toHaveBeenCalled();
    newContent();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("keeps the end in view for later size changes, such as a photo loading", () => {
    newContent();
    chat.contentResized();
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it("keeps the end in view when the keyboard opens or the screen rotates, unless you'd scrolled up", () => {
    chat.viewResized();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
    scrollTo(700);
    chat.viewResized();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });
});

describe("an empty chat", () => {
  it("stays at the top, so its suggestions aren't scrolled away, then follows the first message", () => {
    chat.setEmpty(true);
    chat.goToEnd();
    chat.contentResized();
    chat.viewResized();
    expect(scrollToEnd).not.toHaveBeenCalled();
    chat.setEmpty(false);
    newContent();
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });

  it("does nothing after the screen closes", () => {
    chat.attach(null);
    expect(newContent).not.toThrow();
  });
});

describe("being at the end", () => {
  it("allows a little space, and covers a chat shorter than the screen", () => {
    expect(isNearEnd(at(NEAR_END_DP))).toBe(true);
    expect(isNearEnd(at(NEAR_END_DP + 1))).toBe(false);
    expect(isNearEnd({ contentHeight: 200, viewHeight: 600, offsetY: 0 })).toBe(true);
  });
});

describe("Chat", () => {
  const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const screen = read("app/(tabs)/chat.tsx");
  const hook = read("src/hooks/useChatScroll.ts");

  it("uses it, and goes to the end before sending", () => {
    expect(screen).toMatch(/ref=\{scrollRef\}\s*\{\.\.\.scrollProps\}/);
    expect(screen).toMatch(/goToEnd\(\);\s*void sendMessage\(/);
  });

  it("leaves room for the keyboard, which the message box slides up with", () => {
    expect(screen).toContain("paddingBottom: MESSAGES_PADDING + overlap");
    // The same amount the message box moves, from the same `spaceBelow`.
    expect(screen).toContain("spaceBelow={spaceBelow}");
    expect(screen).toMatch(/useChatScroll\([\s\S]*?spaceBelow,\s*\)/);
    // Outside the selector: useKeyboardState keeps its first selector, so a fold or rotation was missed there.
    expect(hook).toContain("keyboardOverlap(useKeyboardState((state) => state.height), spaceBelow)");
  });

  it("checks again once the keyboard has stopped moving", () => {
    expect(hook).toMatch(/\["keyboardDidShow", "keyboardDidHide"\][\s\S]*KeyboardEvents\.addListener\(event, \(\) => follower\.viewResized\(\)\)/);
  });

  it("notices every kind of new content", () => {
    for (const part of ["messages.length", "streamingResponse.length", "streamingThinking.length", "isLoading", "error"]) {
      expect(/\[messages\.length,[^\]]*\]\.join/.exec(screen)?.[0], part).toContain(part);
    }
  });

  it("is told when it's empty", () => {
    expect(hook).toContain("follower.setEmpty(isEmpty);");
  });
});
