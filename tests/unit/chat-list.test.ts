import { readFileSync } from "node:fs";
import * as SecureStore from "expo-secure-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChangeOnlyStorage } from "@/stores/chat-storage";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { formatChatTime, formatFullTime } from "@/utils/chat-time";

type State = { messages: string[]; title: string };

function setup() {
  const disk = new Map<string, string>();
  const write = vi.fn(async (name: string, value: string) => void disk.set(name, value));
  const storage = createChangeOnlyStorage<State>({
    getItem: async (name) => disk.get(name) ?? null,
    setItem: write,
    removeItem: async (name) => void disk.delete(name),
  });
  return { storage, write };
}

describe("createChangeOnlyStorage", () => {
  const state: State = { messages: ["hi"], title: "a" };

  it("saves only when something changed, and reads it back", async () => {
    const { storage, write } = setup();
    await storage.setItem("chat", { state, version: 2 });
    // Zustand makes a new object each time, but the values in it are the same.
    await storage.setItem("chat", { state: { ...state }, version: 2 });
    expect(write).toHaveBeenCalledTimes(1);
    await storage.setItem("chat", { state: { ...state, messages: [...state.messages, "you"] }, version: 2 });
    await storage.setItem("chat", { state: { ...state, title: "b" }, version: 2 });
    expect(write).toHaveBeenCalledTimes(3);
    expect(await storage.getItem("chat")).toEqual({ state: { messages: ["hi"], title: "b" }, version: 2 });
  });

  it("tries again if saving failed, and saves again after it's removed", async () => {
    const { storage, write } = setup();
    write.mockRejectedValueOnce(new Error("locked"));
    await expect(storage.setItem("chat", { state, version: 2 })).rejects.toThrow("locked");
    await storage.setItem("chat", { state, version: 2 });
    expect(write).toHaveBeenCalledTimes(2);
    await storage.removeItem("chat");
    await storage.setItem("chat", { state, version: 2 });
    expect(write).toHaveBeenCalledTimes(3);
  });
});

describe("saving chats", () => {
  const store = () => useChatStore.getState();
  const saves = () => vi.mocked(SecureStore.setItemAsync).mock.calls.filter(([key]) => key === "offlinemate-chat");

  beforeEach(() => {
    store().clearAllConversations();
    vi.mocked(SecureStore.setItemAsync).mockClear();
  });
  afterEach(() => useSettingsStore.setState({ persistChatHistory: false }));

  it.each([true, false])("doesn't save for each piece of a reply (keep chats: %s)", async (keep) => {
    useSettingsStore.setState({ persistChatHistory: keep });
    const id = store().createConversation("chat");
    await Promise.resolve();
    vi.mocked(SecureStore.setItemAsync).mockClear();
    store().setReplyQueue([id]);
    for (let i = 0; i < 200; i++) store().setStreamingResponse("word ".repeat(i));
    store().setReplyQueue([]);
    expect(saves()).toHaveLength(0);
  });

  it("still saves every message, new chat, rename and delete straight away", () => {
    useSettingsStore.setState({ persistChatHistory: true });
    const id = store().createConversation("chat");
    store().pushMessage({ id: "m1", role: "user", content: "hello", createdAt: 1 }, id);
    store().renameConversation(id, "Renamed");
    expect(saves()).toHaveLength(3);
    expect(JSON.parse(saves().at(-1)![1]).state).toMatchObject({
      conversations: [{ id, title: "Renamed" }],
      messages: [{ content: "hello" }],
      activeConversationId: id,
    });
    store().deleteConversation(id);
    expect(JSON.parse(saves().at(-1)![1]).state).toEqual({ messages: [], conversations: [], activeConversationId: null });
  });

  it("removes saved chats after Keep chats is turned off", () => {
    useSettingsStore.setState({ persistChatHistory: true });
    store().createConversation("private");
    useSettingsStore.setState({ persistChatHistory: false });
    store().clearAllConversations();
    expect(saves().at(-1)![1]).not.toContain("private");
  });
});

describe("chat list", () => {
  const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

  // With every chat drawn, 40 chats used 799 views and 90th percentile frames took 133 ms.
  it.each(["app/(tabs)/chats.tsx", "src/components/ChatListPane.tsx"])("draws only the rows near the screen: %s", (file) => {
    const source = read(file);
    expect(source).toContain("<FlatList");
    expect(source).not.toMatch(/\.map\(\(conversation\)/);
    expect(source).not.toContain("toLocaleString");
  });

  it("doesn't redraw rows that haven't changed", () => {
    expect(read("src/components/ChatListRow.tsx")).toContain("export const ChatListRow = memo(");
    const pane = read("src/components/ChatListPane.tsx");
    expect(pane).toContain("const PaneRow = memo(");
    expect(pane).toContain("export const ChatListPane = memo(");
    expect(read("app/(tabs)/chat.tsx")).toContain("<ChatListPane onNewChat={newChatFromList} />");
    const screen = read("app/(tabs)/chats.tsx");
    for (const prop of ["onOpen={open}", "onDelete={confirmDelete}", "onStartRename={setRenamingId}", "onFinishRename={finishRename}"]) {
      expect(screen).toContain(prop);
    }
  });

  it("shows a rename box only in the row being renamed", () => {
    expect(read("src/components/ChatListRow.tsx")).toMatch(/\{renaming \? \(\s*<RenameBox/);
  });

  // Found testing 0.15.0 with 35 chats: a quick flick drifting about 19° to the right was taken by the row's
  // swipe-to-delete, and the list didn't move.
  it("lets the list scroll before a row's swipe-to-delete takes the touch", () => {
    const row = read("src/components/ChatListRow.tsx");
    expect(row).toContain("dragOffsetFromLeft={SWIPE_NEVER}");
    expect(row).toContain("dragOffsetFromRight={-SWIPE_START_PX}");
    expect(row).not.toContain("renderLeftActions");
  });

  it("saves a rename when you leave the screen", () => {
    expect(read("app/(tabs)/chats.tsx")).toContain("useFocusEffect(useCallback(() => () => Keyboard.dismiss(), []));");
    expect(read("src/components/ChatListRow.tsx")).toContain("onBlur={finish}");
  });

  it("uses the new time zone after the phone's offset changes", () => {
    const make = vi.spyOn(Intl, "DateTimeFormat");
    const offset = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(-12345);
    formatChatTime(0);
    formatChatTime(1);
    expect(make).toHaveBeenCalledTimes(1);
    offset.mockReturnValue(300);
    formatChatTime(2);
    expect(make).toHaveBeenCalledTimes(2);
  });

  // "12/3/2026" is 3 December in the US and 12 March in most other places.
  describe("dates, like a messaging app", () => {
    const now = new Date(2026, 11, 5, 14, 0).getTime(); // Sat 5 Dec 2026, 2 PM
    const at = (month: number, day: number, hour = 9, minute = 30, year = 2026) =>
      new Date(year, month, day, hour, minute, 5).getTime();

    it("shows only the time today, without seconds", () => {
      const text = formatChatTime(at(11, 5, 0, 5), now);
      expect(text).toMatch(/12:05|0:05/);
      expect(text).not.toMatch(/2026|Dec|:05:05/);
    });

    it("says Yesterday, then the weekday for the rest of the week", () => {
      expect(formatChatTime(at(11, 4, 23, 59), now)).toBe("Yesterday");
      expect(formatChatTime(at(11, 3), now)).toBe("Thu");
      expect(formatChatTime(at(10, 29), now)).toBe("Sun");
    });

    it("writes the month as a word, with the year only for earlier years", () => {
      const thisYear = formatChatTime(at(10, 28), now);
      expect(thisYear).toMatch(/Nov/);
      expect(thisYear).toMatch(/28/);
      expect(thisYear).not.toMatch(/2026|\//);
      const earlier = formatChatTime(at(11, 3, 9, 30, 2025), now);
      expect(earlier).toMatch(/Dec/);
      expect(earlier).toMatch(/2025/);
      expect(earlier).not.toMatch(/\//);
    });

    it("shows the whole date if the time is later than now (a wrong clock)", () => {
      expect(formatChatTime(at(11, 9), now)).toMatch(/Dec.*2026|2026.*Dec/);
    });

    it("counts days by the calendar across a clock change", () => {
      // 1 Nov to 2 Nov is 25 hours where clocks go back; it's still Yesterday.
      expect(formatChatTime(new Date(2026, 10, 1, 1, 0).getTime(), new Date(2026, 10, 2, 23, 0).getTime())).toBe(
        "Yesterday",
      );
    });

    it("gives notes the whole date and time, without seconds or a numeric month", () => {
      const text = formatFullTime(at(11, 3, 16, 50));
      expect(text).toMatch(/Dec/);
      expect(text).toMatch(/2026/);
      expect(text).toMatch(/50/);
      expect(text).not.toMatch(/50:05|\//);
      expect(read("app/(tabs)/notes.tsx")).toContain("{formatFullTime(selectedNote.created_at)}");
      expect(read("app/(tabs)/notes.tsx")).not.toContain("toLocaleString()");
    });
  });
});
