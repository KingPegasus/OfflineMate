import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

// Asked for in 0.15.0: the model's thinking is a technical detail; otherwise Chat shows only the dots.
describe("the model's thinking in Chat", () => {
  const chat = read("app/(tabs)/chat.tsx");

  it("shows the live thinking only with technical details on", () => {
    expect(chat).toContain("const showLiveThinking = showTechnicalDetails && isLoading && streamingHasThinkTag;");
    expect(chat).toContain("visible={showLiveThinking}");
  });

  it("shows the dots until the answer starts while the thinking is hidden", () => {
    expect(chat).toContain("isLoading && !isWaiting && !streamingResponse && !showLiveThinking ? <TypingBubble /> : null");
  });

  it("hides the saved thinking under answers with technical details off", () => {
    expect(chat).toContain("thinking={showTechnicalDetails ? m.thinking : undefined}");
  });

  it("says so in the setting's help, in the app and on the website", () => {
    expect(read("app/(tabs)/settings.tsx")).toContain("Shows how the model thought each answer through");
    expect(read("website/settings.html")).toContain("Shows how the model thought each answer through");
  });
});
