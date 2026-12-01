import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

describe("Android's keyboard mode", () => {
  it("starts as resize, the mode react-native-keyboard-controller uses in Chat", () => {
    // The library uses "resize" while Chat's message box is open and puts the starting mode back when it
    // closes. With "pan", pressing Back and reopening quickly could leave the new screen in "pan". Android
    // then moved the whole screen up, and the app moved the message box up as well, so the header left the
    // screen and a big gap opened above the keyboard (Galaxy S23 Ultra, 0.14.0).
    const app = JSON.parse(read("app.json")) as { expo: { android: { softwareKeyboardLayoutMode?: string } } };
    expect(app.expo.android.softwareKeyboardLayoutMode).toBe("resize");
  });

  it("isn't changed anywhere else in the app", () => {
    for (const file of ["app/_layout.tsx", "app/(tabs)/chat.tsx", "src/hooks/useChatScroll.ts", "src/components/ChatComposer.tsx", "src/components/ComposerKeyboardView.tsx"]) {
      expect(read(file), file).not.toMatch(/setInputMode|setDefaultMode|SOFT_INPUT_ADJUST/);
    }
  });
});

describe("renaming a chat", () => {
  it("scrolls the title being renamed above the keyboard", () => {
    const chats = read("app/(tabs)/chats.tsx");
    // The list scrolls with it, and the rename box is inside its rows.
    expect(chats).toMatch(/renderScrollComponent=\{\(props\) => \(\s*<KeyboardAwareScrollView \{\.\.\.props\} bottomOffset=\{RENAME_KEYBOARD_GAP\} \/>/);
    expect(read("src/components/ChatListRow.tsx")).toContain("<TextInput");
    expect(chats).not.toMatch(/<ScrollView/);
  });
});
