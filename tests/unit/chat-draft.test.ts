import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changeDraft, type ChatDraft } from "@/hooks/useChatDraft";

// Before 0.15.0, a photo attached in one chat stayed in the message box after opening another chat, and
// could be sent there.
describe("message drafts", () => {
  const photo: Record<string, ChatDraft> = { a: { text: "What is this?", imageUri: "file:///photo.jpg" } };

  it("belong to one chat", () => {
    const drafts = changeDraft(photo, "b", { text: "Hello" });
    expect(drafts.a).toEqual(photo.a);
    expect(drafts.b).toEqual({ text: "Hello", imageUri: null });
  });

  it("change only what's given, or work from the current draft", () => {
    expect(changeDraft(photo, "a", { text: "Read the menu" }).a).toEqual({
      text: "Read the menu",
      imageUri: "file:///photo.jpg",
    });
    expect(changeDraft(photo, "a", (d) => ({ text: `${d.text} Please` })).a!.text).toBe("What is this? Please");
  });

  it("are removed when empty, such as after sending", () => {
    expect(changeDraft(photo, "a", { text: "", imageUri: null })).toEqual({});
    expect(changeDraft({}, "b", { text: "" })).toEqual({});
    expect(changeDraft(photo, "a", { text: "" }).a!.imageUri).toBe("file:///photo.jpg");
  });

  it("are used by Chat for both text and photos", () => {
    const chat = readFileSync("app/(tabs)/chat.tsx", "utf8").replace(/\r\n/g, "\n");
    expect(chat).toContain("useChatDraft(activeConversationId)");
    expect(chat).toContain('setDraft({ text: "", imageUri: null });');
    expect(chat).not.toMatch(/useState<string \| null>\(null\);\s*\/\/ photo|setPendingImageUri/);
  });
});
